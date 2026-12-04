import { HEAD_UNIT_PROFILE } from './deviceData';
import type { HeadUnitProcess, WatchdogConfig } from './types';

export function getProtectedPackages(
  processes: HeadUnitProcess[],
  protectForeground: boolean
): string[] {
  return processes
    .filter(
      (p) =>
        p.systemLocked ||
        p.tier === 'system' ||
        p.tier === 'whitelisted' ||
        (p.tier === 'foreground' && protectForeground)
    )
    .map((p) => p.packageName);
}

export function generateShellDaemonScript(
  config: WatchdogConfig,
  processes: HeadUnitProcess[]
): string {
  const protectedPkgs = getProtectedPackages(processes, config.protectForeground);
  const whitelistBlock = protectedPkgs.map((pkg) => `  "${pkg}"`).join('\n');

  return `#!/system/bin/sh
# ==============================================================================
# ОЗУ Страж ГУ — Сверхлёгкий демон мониторинга ОЗУ (~1.1 МБ RAM, без JVM/UI)
# Целевое ГУ: ${HEAD_UNIT_PROFILE.model} | ${HEAD_UNIT_PROFILE.androidVersion} (API ${HEAD_UNIT_PROFILE.apiLevel})
# Сборка: ${HEAD_UNIT_PROFILE.buildNumber}
# ==============================================================================

THRESHOLD_PCT=${config.thresholdPercent}
TARGET_PCT=${config.targetPercent}
POLL_INTERVAL=${config.pollIntervalSec}
LOG_FILE="/data/local/tmp/carmem_guard.log"

# Критические пакеты ГУ (MCU/CAN/SWC, камера, Bluetooth, DSP) и белый список
PROTECTED_REGEX="^(android|system|com\\.android\\.systemui|com\\.android\\.bluetooth|com\\.car\\..*|com\\.ts\\..*${protectedPkgs
    .filter((p) => !p.startsWith('com.android.systemui') && !p.startsWith('com.android.bluetooth') && !p.startsWith('com.car.'))
    .map((p) => '|' + p.replace(/\./g, '\\.'))
    .join('')})$"

# Список защищённых пакетов (для сверки):
# ${whitelistBlock.replace(/\n/g, '\n# ')}

get_mem_used_pct() {
  awk '
    /^MemTotal:/     { total = $2 }
    /^MemAvailable:/ { avail = $2 }
    END {
      if (total > 0) {
        used = total - avail
        printf "%d", (used * 100) / total
      } else {
        print 0
      }
    }
  ' /proc/meminfo
}

get_foreground_pkg() {
  dumpsys activity activities 2>/dev/null | grep -m1 "mResumedActivity" | sed -E 's/.* ([a-zA-Z0-9._]+)\/.*/\\1/'
}

log_msg() {
  echo "$(date '+%H:%M:%S') [CarMem] $1" >> "$LOG_FILE"
  # Ограничиваем размер лога (не более 200 строк), чтобы не расходовать флеш-память
  tail -n 200 "$LOG_FILE" > "$LOG_FILE.tmp" && mv "$LOG_FILE.tmp" "$LOG_FILE"
}

log_msg "Запуск агента для ${HEAD_UNIT_PROFILE.model} (порог: \${THRESHOLD_PCT}%, цель: \${TARGET_PCT}%, шаг: \${POLL_INTERVAL}с)"

while true; do
  USED_PCT=$(get_mem_used_pct)

  if [ "$USED_PCT" -ge "$THRESHOLD_PCT" ]; then
    FG_PKG=$(get_foreground_pkg)
    log_msg "Порог превышен: ОЗУ \${USED_PCT}% >= \${THRESHOLD_PCT}%. Активное окно: \${FG_PKG:-нет}"

    # Получаем пользовательские фоновые процессы, отсортированные по убыванию RSS (КБ)
    ps -A -o RSS,NAME | awk 'NR>1 && $1 ~ /^[0-9]+$/ && $2 ~ /\\./ {print $1, $2}' | sort -rn | while read -r RSS_KB PKG; do
      CUR_PCT=$(get_mem_used_pct)
      [ "$CUR_PCT" -le "$TARGET_PCT" ] && break

      # Пропускаем активное окно водителя
      if [ "${config.protectForeground ? '1' : '0'}" = "1" ] && [ "$PKG" = "$FG_PKG" ]; then
        continue
      fi

      # Пропускаем системные процессы ГУ и белый список
      echo "$PKG" | grep -Eq "$PROTECTED_REGEX" && continue

      # Закрываем только некритичный фоновый процесс
      am force-stop "$PKG" 2>/dev/null || am kill "$PKG" 2>/dev/null
      RSS_MB=$((RSS_KB / 1024))
      log_msg "Остановлен некритичный процесс $PKG (~\${RSS_MB} МБ)"
    done

    AFTER_PCT=$(get_mem_used_pct)
    log_msg "Очистка завершена: ОЗУ \${USED_PCT}% -> \${AFTER_PCT}%"
  fi

  sleep "$POLL_INTERVAL"
done
`;
}

export function generateAndroidJavaService(
  config: WatchdogConfig,
  processes: HeadUnitProcess[]
): string {
  const protectedPkgs = getProtectedPackages(processes, config.protectForeground);
  const setEntries = protectedPkgs.map((pkg) => `        "${pkg}"`).join(',\n');

  return `package com.carmem.guard;

import android.app.ActivityManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Process;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Сверхлёгкий Foreground-сервис для Android 9 (API 28) — ${HEAD_UNIT_PROFILE.model}
 * Потребление ОЗУ: ~4.4–4.8 МБ (без Jetpack Compose, WebView и тяжёлых библиотек).
 * Работает в фоновом HandlerThread с низким приоритетом THREAD_PRIORITY_BACKGROUND.
 */
public final class RamGuardService extends Service {
    private static final int THRESHOLD_PERCENT = ${config.thresholdPercent};
    private static final int TARGET_PERCENT = ${config.targetPercent};
    private static final long POLL_INTERVAL_MS = ${config.pollIntervalSec * 1000}L;
    private static final String CHANNEL_ID = "carmem_guard_low";

    private static final Set<String> PROTECTED_PACKAGES = Collections.unmodifiableSet(
        new HashSet<>(Arrays.asList(
${setEntries}
        ))
    );

    private HandlerThread workerThread;
    private Handler workerHandler;
    private ActivityManager activityManager;
    private final ActivityManager.MemoryInfo memInfo = new ActivityManager.MemoryInfo();

    private final Runnable monitorTask = new Runnable() {
        @Override
        public void run() {
            checkAndReclaimMemory();
            workerHandler.postDelayed(this, POLL_INTERVAL_MS);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        activityManager = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
        startMinimalForegroundNotification();

        workerThread = new HandlerThread("CarMemWatchdog", Process.THREAD_PRIORITY_BACKGROUND);
        workerThread.start();
        workerHandler = new Handler(workerThread.getLooper());
        workerHandler.post(monitorTask);
    }

    private void checkAndReclaimMemory() {
        if (activityManager == null) return;
        activityManager.getMemoryInfo(memInfo);
        if (memInfo.totalMem <= 0L) return;

        int usedPercent = (int) (((memInfo.totalMem - memInfo.availMem) * 100L) / memInfo.totalMem);
        if (usedPercent < THRESHOLD_PERCENT) return;

        List<ActivityManager.RunningAppProcessInfo> running = activityManager.getRunningAppProcesses();
        if (running == null) return;

        for (ActivityManager.RunningAppProcessInfo proc : running) {
            // Пропускаем активное окно на экране (IMPORTANCE_FOREGROUND) и системные службы
            if (proc.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND_SERVICE) {
                continue;
            }
            if (proc.pkgList == null) continue;

            for (String pkg : proc.pkgList) {
                if (isProtected(pkg)) continue;
                activityManager.killBackgroundProcesses(pkg);
            }

            activityManager.getMemoryInfo(memInfo);
            int currentPct = (int) (((memInfo.totalMem - memInfo.availMem) * 100L) / memInfo.totalMem);
            if (currentPct <= TARGET_PERCENT) {
                break;
            }
        }
    }

    private boolean isProtected(String pkg) {
        if (pkg == null || pkg.equals(getPackageName())) return true;
        if (pkg.startsWith("com.car.") || pkg.startsWith("com.ts.") || pkg.startsWith("com.android.systemui")) {
            return true;
        }
        return PROTECTED_PACKAGES.contains(pkg);
    }

    private void startMinimalForegroundNotification() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID, "ОЗУ Страж ГУ", NotificationManager.IMPORTANCE_MIN
            );
            nm.createNotificationChannel(ch);
        }
        Notification notification = new Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("ОЗУ Страж активен")
            .setContentText("Порог: " + THRESHOLD_PERCENT + "% · Цель: " + TARGET_PERCENT + "%")
            .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
            .setOngoing(true)
            .build();
        startForeground(1009, notification);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        if (workerHandler != null) workerHandler.removeCallbacks(monitorTask);
        if (workerThread != null) workerThread.quitSafely();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
`;
}

export function generateAdbInstallCommands(config: WatchdogConfig): string {
  return `# 1. Подключение к ГУ ${HEAD_UNIT_PROFILE.model} по USB или Wi-Fi ADB (MAC ${HEAD_UNIT_PROFILE.wifiMac})
adb devices

# 2. Копирование сверхлёгкого скрипта-демона (~1.1 МБ ОЗУ) на ГУ
adb push carmem_guard.sh /data/local/tmp/carmem_guard.sh
adb shell chmod +x /data/local/tmp/carmem_guard.sh

# 3. Фоновый запуск (порог ${config.thresholdPercent}%, цель ${config.targetPercent}%, опрос каждые ${config.pollIntervalSec} с)
adb shell "nohup /data/local/tmp/carmem_guard.sh >/dev/null 2>&1 &"

# 4. Проверка потребления ОЗУ самим агентом и журнала срабатываний
adb shell "ps -A -o RSS,NAME | grep carmem || tail -n 15 /data/local/tmp/carmem_guard.log"`;
}
