import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Cpu, Download, ListFilter, Trash2 } from 'lucide-react';
import { DeployAndroidView } from './components/DeployAndroidView';
import { DeviceProfileView } from './components/DeviceProfileView';
import { MonitorView } from './components/MonitorView';
import { ProcessesView } from './components/ProcessesView';
import {
  DEFAULT_WATCHDOG_CONFIG,
  HEAD_UNIT_PROFILE,
  INITIAL_PROCESSES,
} from './engine/deviceData';
import {
  calculateMemorySnapshot,
  executeCleanup,
  injectMemoryOverload,
  tickProcessMemory,
} from './engine/ramEngine';
import type {
  CleanupEvent,
  HeadUnitProcess,
  RamCapacityMb,
  RamHistoryPoint,
  WatchdogConfig,
} from './engine/types';

type NavTab = 'monitor' | 'processes' | 'deploy' | 'profile';

const STORAGE_CONFIG_KEY = 'carmem_guard_config_v1';
const STORAGE_PROCESSES_KEY = 'carmem_guard_processes_v1';

const NAV_ITEMS: { id: NavTab; label: string; breadcrumb: string; icon: typeof Activity }[] = [
  { id: 'monitor', label: 'Мониторинг ОЗУ', breadcrumb: 'Мониторинг ОЗУ', icon: Activity },
  { id: 'processes', label: 'Процессы и правила', breadcrumb: 'Процессы и правила', icon: ListFilter },
  { id: 'deploy', label: 'Установка на ГУ', breadcrumb: 'Установка на Android 9', icon: Download },
  { id: 'profile', label: 'Профиль ГУ', breadcrumb: 'Профиль spm8666p1_64_car', icon: Cpu },
];

function formatClock(date = new Date()): string {
  return date.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function loadStoredConfig(): WatchdogConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_CONFIG_KEY);
    if (!raw) return DEFAULT_WATCHDOG_CONFIG;
    const parsed = JSON.parse(raw) as Partial<WatchdogConfig>;
    return { ...DEFAULT_WATCHDOG_CONFIG, ...parsed };
  } catch {
    return DEFAULT_WATCHDOG_CONFIG;
  }
}

function loadStoredProcesses(): HeadUnitProcess[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_PROCESSES_KEY);
    if (!raw) return INITIAL_PROCESSES;
    const parsed = JSON.parse(raw) as HeadUnitProcess[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : INITIAL_PROCESSES;
  } catch {
    return INITIAL_PROCESSES;
  }
}

function buildInitialHistory(
  processes: HeadUnitProcess[],
  config: WatchdogConfig
): RamHistoryPoint[] {
  const snap = calculateMemorySnapshot(processes, config);
  const now = Date.now();
  const points: RamHistoryPoint[] = [];
  for (let i = 11; i >= 0; i--) {
    const t = new Date(now - i * config.pollIntervalSec * 1000);
    const drift = Math.sin(i * 0.7) * 1.4 - i * 0.25;
    const pct = Math.max(25, Math.min(98, Number((snap.usedPercent + drift).toFixed(1))));
    points.push({
      timeLabel: formatClock(t),
      usedPercent: pct,
      usedMb: Math.round((pct / 100) * config.totalRamMb),
    });
  }
  return points;
}

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('monitor');
  const [config, setConfig] = useState<WatchdogConfig>(() => loadStoredConfig());
  const [processes, setProcesses] = useState<HeadUnitProcess[]>(() => loadStoredProcesses());
  const [history, setHistory] = useState<RamHistoryPoint[]>(() =>
    buildInitialHistory(loadStoredProcesses(), loadStoredConfig())
  );
  const [logs, setLogs] = useState<CleanupEvent[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const configRef = useRef(config);
  configRef.current = config;

  const processesRef = useRef(processes);
  processesRef.current = processes;

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota errors
    }
  }, [config]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_PROCESSES_KEY, JSON.stringify(processes));
    } catch {
      // Ignore storage quota errors
    }
  }, [processes]);

  const snapshot = useMemo(
    () => calculateMemorySnapshot(processes, config),
    [processes, config]
  );

  const showNotice = (msg: string) => {
    setNotice(msg);
  };

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(id);
  }, [notice]);

  const appendHistoryPoint = (
    nextProcs: HeadUnitProcess[],
    cfg: WatchdogConfig,
    cleaned = false
  ) => {
    const snap = calculateMemorySnapshot(nextProcs, cfg);
    setHistory((prev) => [
      ...prev.slice(-23),
      {
        timeLabel: formatClock(),
        usedPercent: snap.usedPercent,
        usedMb: snap.usedMb,
        cleaned,
      },
    ]);
  };

  // Live polling loop simulating the lightweight head unit daemon
  useEffect(() => {
    const intervalMs = config.pollIntervalSec * 1000;
    const timer = window.setInterval(() => {
      const cfg = configRef.current;
      const ticked = tickProcessMemory(processesRef.current, 1);

      if (cfg.autoCleanEnabled) {
        const { nextProcesses, event } = executeCleanup(
          ticked,
          cfg,
          'auto',
          formatClock()
        );
        if (event) {
          setProcesses(nextProcesses);
          setLogs((prev) => [event, ...prev].slice(0, 30));
          appendHistoryPoint(nextProcesses, cfg, true);
          showNotice(
            `Автоочистка освободила ${event.freedMb} МБ (${event.beforePercent.toFixed(1)}% → ${event.afterPercent.toFixed(1)}%)`
          );
          return;
        }
      }

      setProcesses(ticked);
      appendHistoryPoint(ticked, cfg, false);
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [config.pollIntervalSec]);

  const handleUpdateConfig = (patch: Partial<WatchdogConfig>) => {
    const nextCfg = { ...config, ...patch };
    setConfig(nextCfg);

    // If threshold was lowered below current usage and auto-clean is on, evaluate immediately
    if (nextCfg.autoCleanEnabled) {
      const { nextProcesses, event } = executeCleanup(
        processes,
        nextCfg,
        'auto',
        formatClock()
      );
      if (event) {
        setProcesses(nextProcesses);
        setLogs((prev) => [event, ...prev].slice(0, 30));
        appendHistoryPoint(nextProcesses, nextCfg, true);
        showNotice(
          `Порог ${nextCfg.thresholdPercent}% сработал: освобождено ${event.freedMb} МБ`
        );
      }
    }
  };

  const handleManualClean = () => {
    const { nextProcesses, event } = executeCleanup(
      processes,
      config,
      'manual',
      formatClock()
    );
    if (!event) {
      showNotice('Нет активных некритичных процессов для закрытия.');
      return;
    }
    setProcesses(nextProcesses);
    setLogs((prev) => [event, ...prev].slice(0, 30));
    appendHistoryPoint(nextProcesses, config, true);
    showNotice(
      `Освобождено ${event.freedMb} МБ · закрыто процессов: ${event.terminated.length}`
    );
  };

  const handleInjectOverload = () => {
    const overloaded = injectMemoryOverload(processes, config);
    const overSnap = calculateMemorySnapshot(overloaded, config);

    setProcesses(overloaded);
    appendHistoryPoint(overloaded, config, false);

    if (config.autoCleanEnabled) {
      showNotice(
        `Перегрузка ОЗУ ${overSnap.usedPercent.toFixed(1)}% — сторожевой агент закрывает некритичные процессы...`
      );
      window.setTimeout(() => {
        const latestCfg = configRef.current;
        const { nextProcesses, event } = executeCleanup(
          processesRef.current,
          latestCfg,
          'auto',
          formatClock()
        );
        if (event) {
          setProcesses(nextProcesses);
          setLogs((prev) => [event, ...prev].slice(0, 30));
          appendHistoryPoint(nextProcesses, latestCfg, true);
          showNotice(
            `Автоочистка: −${event.freedMb} МБ (${event.beforePercent.toFixed(1)}% → ${event.afterPercent.toFixed(1)}%). Системные службы ГУ не затронуты.`
          );
        }
      }, 650);
    } else {
      showNotice(
        `ОЗУ повышено до ${overSnap.usedPercent.toFixed(1)}%. Автоочистка выключена — очистите вручную.`
      );
    }
  };

  const handleRestoreBackground = () => {
    const restored = processes.map((p) =>
      !p.running && !p.systemLocked
        ? { ...p, running: true, memoryMb: p.baseMemoryMb, idleMinutes: 12 }
        : p
    );
    setProcesses(restored);
    appendHistoryPoint(restored, config, false);
    showNotice('Фоновые приложения перезапущены для тестирования.');
  };

  const handleKillProcess = (id: string) => {
    const target = processes.find((p) => p.id === id);
    if (!target || target.systemLocked || !target.running) return;

    const before = calculateMemorySnapshot(processes, config);
    const nextProcs = processes.map((p) =>
      p.id === id ? { ...p, running: false, memoryMb: 0 } : p
    );
    const after = calculateMemorySnapshot(nextProcs, config);
    const freedMb = Math.round(target.memoryMb);

    const evt: CleanupEvent = {
      id: `manual-${Date.now()}`,
      timestamp: formatClock(),
      trigger: 'manual',
      beforePercent: before.usedPercent,
      afterPercent: after.usedPercent,
      freedMb,
      terminated: [
        {
          packageName: target.packageName,
          label: target.label,
          freedMb,
          reason: target.criticalReason,
        },
      ],
    };

    setProcesses(nextProcs);
    setLogs((prev) => [evt, ...prev].slice(0, 30));
    appendHistoryPoint(nextProcs, config, true);
    showNotice(`Процесс «${target.label}» закрыт (−${freedMb} МБ)`);
  };

  const handleRestartProcess = (id: string) => {
    const nextProcs = processes.map((p) =>
      p.id === id ? { ...p, running: true, memoryMb: p.baseMemoryMb, idleMinutes: 5 } : p
    );
    setProcesses(nextProcs);
    appendHistoryPoint(nextProcs, config, false);
  };

  const handleToggleWhitelist = (id: string) => {
    setProcesses((prev) =>
      prev.map((p) => {
        if (p.id !== id || p.systemLocked || p.tier === 'foreground') return p;
        const nextTier = p.tier === 'whitelisted' ? 'background' : 'whitelisted';
        return {
          ...p,
          tier: nextTier,
          criticalReason:
            nextTier === 'whitelisted'
              ? 'В белом списке пользователя — защищено от автозакрытия'
              : 'Фоновый процесс — может быть закрыт при превышении порога ОЗУ',
        };
      })
    );
  };

  const handleAddCustomProcess = (proc: HeadUnitProcess) => {
    const nextProcs = [...processes, proc];
    setProcesses(nextProcs);
    appendHistoryPoint(nextProcs, config, false);
    showNotice(`Пакет ${proc.packageName} добавлен в правила ГУ.`);
  };

  const handleChangeRamCapacity = (totalRamMb: RamCapacityMb) => {
    const nextCfg = { ...config, totalRamMb };
    setConfig(nextCfg);
    appendHistoryPoint(processes, nextCfg, false);
    showNotice(`Объём ОЗУ профиля ГУ обновлён: ${totalRamMb / 1024} ГБ`);
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#0B0F14] text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Sidebar Navigation */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-800/80 bg-[#0F141C]">
        <div className="h-16 px-5 flex items-center border-b border-slate-800/80">
          <span className="text-base font-bold tracking-tight text-slate-50 whitespace-nowrap">
            ОЗУ Страж ГУ
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Основная навигация">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full h-11 px-3.5 rounded-md flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap text-left ${
                  active
                    ? 'bg-blue-600/15 text-blue-300'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 text-xs text-slate-400 space-y-1">
          <div className="font-mono text-slate-200 truncate">{HEAD_UNIT_PROFILE.model}</div>
          <div>
            {HEAD_UNIT_PROFILE.androidVersion} · {config.totalRamMb / 1024} ГБ ОЗУ
          </div>
          <div className="font-mono tabular-nums text-emerald-400">
            Агент: {snapshot.ownFootprintMb.toFixed(1)} МБ ({snapshot.ownFootprintPercent.toFixed(2)}%)
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="h-16 px-4 sm:px-6 border-b border-slate-800/80 bg-[#0F141C] flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-2 min-w-0 text-sm">
            <span className="font-semibold text-slate-100 lg:hidden whitespace-nowrap shrink-0">
              ОЗУ Страж ГУ
            </span>
            <span className="hidden sm:inline lg:hidden text-slate-600" aria-hidden="true">
              /
            </span>
            <span className="hidden lg:inline font-mono text-xs text-slate-400 whitespace-nowrap shrink-0">
              {HEAD_UNIT_PROFILE.model}
            </span>
            <span className="hidden lg:inline text-slate-600" aria-hidden="true">
              /
            </span>
            <h1 className="hidden sm:block text-sm font-semibold text-slate-100 truncate">
              {currentNav.breadcrumb}
            </h1>
          </div>

          <button
            type="button"
            onClick={handleManualClean}
            disabled={snapshot.killableCount === 0}
            className="inline-flex items-center gap-2 h-10 px-3.5 sm:px-4 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-400"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="sm:hidden">Очистить ОЗУ</span>
            <span className="hidden sm:inline">Очистить ОЗУ сейчас</span>
          </button>
        </header>

        {/* Mobile Compact Tab Bar (not fixed/sticky so mobile sticky height stays well under 15%) */}
        <nav
          aria-label="Мобильная навигация"
          className="lg:hidden border-b border-slate-800/80 bg-[#0F141C] px-3 py-2 flex items-center gap-1 overflow-x-auto"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`h-10 px-3 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Subtle inline action confirmation banner */}
        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="px-4 sm:px-6 py-2.5 bg-blue-950/60 border-b border-blue-800/50 text-xs text-blue-200 flex items-center justify-between gap-4"
          >
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-blue-300 hover:text-white text-xs whitespace-nowrap shrink-0"
            >
              Скрыть
            </button>
          </div>
        )}

        {/* Active View Container */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'monitor' && (
            <MonitorView
              snapshot={snapshot}
              config={config}
              processes={processes}
              history={history}
              logs={logs}
              onUpdateConfig={handleUpdateConfig}
              onManualClean={handleManualClean}
              onInjectOverload={handleInjectOverload}
              onRestoreBackground={handleRestoreBackground}
              onKillProcess={handleKillProcess}
              onToggleWhitelist={handleToggleWhitelist}
              onOpenProcessesTab={() => setActiveTab('processes')}
              onClearLogs={() => setLogs([])}
            />
          )}

          {activeTab === 'processes' && (
            <ProcessesView
              processes={processes}
              protectForeground={config.protectForeground}
              onToggleWhitelist={handleToggleWhitelist}
              onKillProcess={handleKillProcess}
              onRestartProcess={handleRestartProcess}
              onAddCustomProcess={handleAddCustomProcess}
            />
          )}

          {activeTab === 'deploy' && (
            <DeployAndroidView config={config} processes={processes} />
          )}

          {activeTab === 'profile' && (
            <DeviceProfileView
              totalRamMb={config.totalRamMb}
              onChangeRamCapacity={handleChangeRamCapacity}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
