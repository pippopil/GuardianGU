export type ProcessTier = 'system' | 'whitelisted' | 'foreground' | 'background';

export type RamCapacityMb = 2048 | 3072 | 4096 | 6144;

export type PollIntervalSec = 3 | 5 | 10 | 15;

export type DaemonMode = 'shell' | 'java_service';

export interface HeadUnitProfile {
  deviceName: string;
  model: string;
  androidVersion: string;
  apiLevel: number;
  buildNumber: string;
  socPlatform: string;
  wifiMac: string;
  bluetoothMac: string;
  simStatus: string;
  photos: {
    id: string;
    src: string;
    caption: string;
  }[];
}

export interface HeadUnitProcess {
  id: string;
  packageName: string;
  label: string;
  category: string;
  tier: ProcessTier;
  systemLocked: boolean;
  memoryMb: number;
  baseMemoryMb: number;
  leakRateMbPerTick: number;
  idleMinutes: number;
  running: boolean;
  criticalReason: string;
}

export interface WatchdogConfig {
  totalRamMb: RamCapacityMb;
  thresholdPercent: number;
  targetPercent: number;
  pollIntervalSec: PollIntervalSec;
  autoCleanEnabled: boolean;
  protectForeground: boolean;
  daemonMode: DaemonMode;
}

export interface MemorySnapshot {
  totalRamMb: number;
  kernelReservedMb: number;
  ownFootprintMb: number;
  ownFootprintPercent: number;
  systemProcessesMb: number;
  protectedAppsMb: number;
  backgroundHogsMb: number;
  usedMb: number;
  freeMb: number;
  usedPercent: number;
  status: 'nominal' | 'warning' | 'critical';
  killableCount: number;
  reclaimableMb: number;
}

export interface TerminatedProcessRecord {
  packageName: string;
  label: string;
  freedMb: number;
  reason: string;
}

export interface CleanupEvent {
  id: string;
  timestamp: string;
  trigger: 'auto' | 'manual';
  beforePercent: number;
  afterPercent: number;
  freedMb: number;
  terminated: TerminatedProcessRecord[];
}

export interface RamHistoryPoint {
  timeLabel: string;
  usedPercent: number;
  usedMb: number;
  cleaned?: boolean;
}

export interface CustomPackageValidation {
  valid: boolean;
  error?: string;
}
