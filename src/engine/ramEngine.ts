import type {
  CleanupEvent,
  CustomPackageValidation,
  DaemonMode,
  HeadUnitProcess,
  MemorySnapshot,
  PollIntervalSec,
  TerminatedProcessRecord,
  WatchdogConfig,
} from './types';

export function getAgentFootprintMb(
  daemonMode: DaemonMode,
  pollIntervalSec: PollIntervalSec
): number {
  const intervalOffset =
    pollIntervalSec === 3 ? 0.2 : pollIntervalSec === 5 ? 0 : pollIntervalSec === 10 ? -0.2 : -0.3;

  if (daemonMode === 'shell') {
    return Number((1.1 + intervalOffset * 0.5).toFixed(1));
  }
  return Number((4.6 + intervalOffset).toFixed(1));
}

export function getKernelReservedMb(totalRamMb: number): number {
  // Android 9 ARM64 kernel + ION/GPU framebuffer + ZRAM base on MT8666
  return Math.round(totalRamMb * 0.12);
}

export function isProcessKillable(
  proc: HeadUnitProcess,
  protectForeground: boolean
): boolean {
  if (!proc.running) return false;
  if (proc.systemLocked || proc.tier === 'system') return false;
  if (proc.tier === 'whitelisted') return false;
  if (proc.tier === 'foreground' && protectForeground) return false;
  return true;
}

export function computeKillScore(
  proc: HeadUnitProcess,
  protectForeground = true
): number {
  if (!isProcessKillable(proc, protectForeground)) {
    return 0;
  }
  const memoryWeight = proc.memoryMb * 1.2;
  const idleWeight = Math.min(proc.idleMinutes, 120) * 2.2;
  const leakWeight = proc.leakRateMbPerTick * 20;
  return Math.round(memoryWeight + idleWeight + leakWeight);
}

export function calculateMemorySnapshot(
  processes: HeadUnitProcess[],
  config: WatchdogConfig
): MemorySnapshot {
  const kernelReservedMb = getKernelReservedMb(config.totalRamMb);
  const ownFootprintMb = getAgentFootprintMb(config.daemonMode, config.pollIntervalSec);

  let systemProcessesMb = 0;
  let protectedAppsMb = 0;
  let backgroundHogsMb = 0;
  let killableCount = 0;
  let reclaimableMb = 0;

  for (const proc of processes) {
    if (!proc.running) continue;
    if (proc.systemLocked || proc.tier === 'system') {
      systemProcessesMb += proc.memoryMb;
    } else if (
      proc.tier === 'whitelisted' ||
      (proc.tier === 'foreground' && config.protectForeground)
    ) {
      protectedAppsMb += proc.memoryMb;
    } else {
      backgroundHogsMb += proc.memoryMb;
      killableCount += 1;
      reclaimableMb += proc.memoryMb;
    }
  }

  const rawUsedMb =
    kernelReservedMb + ownFootprintMb + systemProcessesMb + protectedAppsMb + backgroundHogsMb;
  const usedMb = Math.min(config.totalRamMb, Math.round(rawUsedMb));
  const freeMb = Math.max(0, config.totalRamMb - usedMb);
  const usedPercent = Math.min(100, Math.round((usedMb / config.totalRamMb) * 1000) / 10);
  const ownFootprintPercent = Number(((ownFootprintMb / config.totalRamMb) * 100).toFixed(2));

  let status: MemorySnapshot['status'] = 'nominal';
  if (usedPercent >= config.thresholdPercent) {
    status = 'critical';
  } else if (usedPercent >= config.thresholdPercent - 10) {
    status = 'warning';
  }

  return {
    totalRamMb: config.totalRamMb,
    kernelReservedMb,
    ownFootprintMb,
    ownFootprintPercent,
    systemProcessesMb: Math.round(systemProcessesMb),
    protectedAppsMb: Math.round(protectedAppsMb),
    backgroundHogsMb: Math.round(backgroundHogsMb),
    usedMb,
    freeMb,
    usedPercent,
    status,
    killableCount,
    reclaimableMb: Math.round(reclaimableMb),
  };
}

export function selectProcessesToTerminate(
  processes: HeadUnitProcess[],
  config: WatchdogConfig,
  trigger: 'auto' | 'manual'
): HeadUnitProcess[] {
  const snapshot = calculateMemorySnapshot(processes, config);

  if (trigger === 'auto' && snapshot.usedPercent < config.thresholdPercent) {
    return [];
  }

  const candidates = processes
    .filter((p) => isProcessKillable(p, config.protectForeground))
    .sort(
      (a, b) =>
        computeKillScore(b, config.protectForeground) -
        computeKillScore(a, config.protectForeground)
    );

  if (candidates.length === 0) {
    return [];
  }

  const targetMb = (config.targetPercent / 100) * config.totalRamMb;
  let projectedUsedMb = snapshot.usedMb;
  const selected: HeadUnitProcess[] = [];

  for (const candidate of candidates) {
    // On manual clean when already below target, still clear top non-critical hog(s)
    if (trigger === 'auto' && projectedUsedMb <= targetMb) {
      break;
    }
    if (trigger === 'manual' && selected.length > 0 && projectedUsedMb <= targetMb) {
      break;
    }
    selected.push(candidate);
    projectedUsedMb -= candidate.memoryMb;
  }

  return selected;
}

export function executeCleanup(
  processes: HeadUnitProcess[],
  config: WatchdogConfig,
  trigger: 'auto' | 'manual',
  timestamp: string
): { nextProcesses: HeadUnitProcess[]; event: CleanupEvent | null } {
  const before = calculateMemorySnapshot(processes, config);
  const toKill = selectProcessesToTerminate(processes, config, trigger);

  if (toKill.length === 0) {
    return { nextProcesses: processes, event: null };
  }

  const killIds = new Set(toKill.map((p) => p.id));
  const terminated: TerminatedProcessRecord[] = toKill.map((p) => ({
    packageName: p.packageName,
    label: p.label,
    freedMb: Math.round(p.memoryMb),
    reason: p.criticalReason,
  }));

  const nextProcesses = processes.map((p) =>
    killIds.has(p.id)
      ? {
          ...p,
          running: false,
          memoryMb: 0,
        }
      : p
  );

  const after = calculateMemorySnapshot(nextProcesses, config);
  const freedMb = terminated.reduce((sum, item) => sum + item.freedMb, 0);

  const event: CleanupEvent = {
    id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp,
    trigger,
    beforePercent: before.usedPercent,
    afterPercent: after.usedPercent,
    freedMb,
    terminated,
  };

  return { nextProcesses, event };
}

export function tickProcessMemory(
  processes: HeadUnitProcess[],
  spikeMultiplier = 1
): HeadUnitProcess[] {
  return processes.map((proc) => {
    if (!proc.running) return proc;
    if (proc.systemLocked || proc.tier === 'system') {
      // Tiny deterministic drift for system processes (+/- 1 MB)
      return proc;
    }
    const growth = proc.leakRateMbPerTick * spikeMultiplier;
    const cap = proc.tier === 'background' ? 980 : 720;
    return {
      ...proc,
      memoryMb: Math.min(cap, Math.round(proc.memoryMb + growth)),
      idleMinutes: proc.tier === 'background' ? proc.idleMinutes + 1 : proc.idleMinutes,
    };
  });
}

export function injectMemoryOverload(
  processes: HeadUnitProcess[],
  config: WatchdogConfig
): HeadUnitProcess[] {
  const targetOverloadPct = Math.min(94, config.thresholdPercent + 6);
  const desiredUsedMb = Math.ceil((targetOverloadPct / 100) * config.totalRamMb);

  const bgCandidates = processes.filter((p) => !p.systemLocked && p.tier === 'background');
  if (bgCandidates.length === 0) return processes;

  // First wake up to 3 background apps at their base memory if stopped
  const selectedIds = new Set(bgCandidates.slice(0, 3).map((p) => p.id));
  const woken = processes.map((proc) => {
    if (!selectedIds.has(proc.id) || proc.running) return proc;
    return {
      ...proc,
      running: true,
      memoryMb: proc.baseMemoryMb,
      idleMinutes: Math.max(proc.idleMinutes, 20),
    };
  });

  const wokenSnap = calculateMemorySnapshot(woken, config);
  const remainingDeltaMb = Math.max(0, desiredUsedMb - wokenSnap.usedMb);
  if (remainingDeltaMb === 0) {
    return woken;
  }

  const perAppBoost = Math.ceil(remainingDeltaMb / selectedIds.size);
  return woken.map((proc) => {
    if (!selectedIds.has(proc.id)) return proc;
    return {
      ...proc,
      memoryMb: Math.min(960, Math.round(proc.memoryMb + perAppBoost)),
      idleMinutes: Math.max(proc.idleMinutes, 25),
    };
  });
}

const PACKAGE_REGEX = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;

export function validateCustomPackage(
  packageName: string,
  label: string,
  memoryMb: number,
  existingProcesses: HeadUnitProcess[]
): CustomPackageValidation {
  const trimmedPkg = packageName.trim();
  const trimmedLabel = label.trim();

  if (!trimmedLabel || trimmedLabel.length < 2) {
    return { valid: false, error: 'Укажите название приложения (минимум 2 символа).' };
  }
  if (!PACKAGE_REGEX.test(trimmedPkg)) {
    return {
      valid: false,
      error: 'Некорректный Android-пакет. Пример: ru.dublgis.dgismobile',
    };
  }
  if (!Number.isFinite(memoryMb) || memoryMb < 10 || memoryMb > 1500) {
    return { valid: false, error: 'Укажите объём ОЗУ от 10 до 1500 МБ.' };
  }
  const exists = existingProcesses.some(
    (p) => p.packageName.toLowerCase() === trimmedPkg.toLowerCase()
  );
  if (exists) {
    return { valid: false, error: 'Этот пакет уже присутствует в списке правил ГУ.' };
  }
  return { valid: true };
}
