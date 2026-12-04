import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_WATCHDOG_CONFIG, INITIAL_PROCESSES } from './deviceData';
import {
  calculateMemorySnapshot,
  computeKillScore,
  executeCleanup,
  getAgentFootprintMb,
  injectMemoryOverload,
  validateCustomPackage,
} from './ramEngine';
import { generateAndroidJavaService, generateShellDaemonScript } from './exportGenerators';

test('agent own footprint stays ultra-low under 6 MB across all modes', () => {
  assert.ok(getAgentFootprintMb('shell', 5) <= 1.5);
  assert.ok(getAgentFootprintMb('shell', 15) < getAgentFootprintMb('shell', 3));
  assert.ok(getAgentFootprintMb('java_service', 5) <= 5.5);
});

test('memory snapshot computes accurate totals and percentages below default threshold', () => {
  const snapshot = calculateMemorySnapshot(INITIAL_PROCESSES, DEFAULT_WATCHDOG_CONFIG);
  assert.equal(snapshot.totalRamMb, 4096);
  assert.equal(snapshot.usedMb + snapshot.freeMb, snapshot.totalRamMb);
  assert.ok(snapshot.usedPercent > 55 && snapshot.usedPercent < DEFAULT_WATCHDOG_CONFIG.thresholdPercent);
  assert.ok(snapshot.ownFootprintPercent < 0.2);
  assert.equal(snapshot.killableCount, 6);
});

test('critical system, whitelisted, and foreground processes always have zero kill score', () => {
  const mcu = INITIAL_PROCESSES.find((p) => p.packageName === 'com.car.swc.mcu')!;
  const backcar = INITIAL_PROCESSES.find((p) => p.packageName === 'com.car.backcar.service')!;
  const music = INITIAL_PROCESSES.find((p) => p.packageName === 'ru.yandex.music')!;
  const navi = INITIAL_PROCESSES.find((p) => p.packageName === 'ru.yandex.yandexnavi')!;
  const youtube = INITIAL_PROCESSES.find((p) => p.packageName === 'com.google.android.youtube')!;

  assert.equal(computeKillScore(mcu, true), 0);
  assert.equal(computeKillScore(backcar, true), 0);
  assert.equal(computeKillScore(music, true), 0);
  assert.equal(computeKillScore(navi, true), 0);
  assert.ok(computeKillScore(youtube, true) > 450);
});

test('auto cleanup only triggers at threshold, respects hysteresis target, and never kills protected apps', () => {
  const stressed = injectMemoryOverload(INITIAL_PROCESSES, DEFAULT_WATCHDOG_CONFIG);
  const before = calculateMemorySnapshot(stressed, DEFAULT_WATCHDOG_CONFIG);
  assert.ok(before.usedPercent >= DEFAULT_WATCHDOG_CONFIG.thresholdPercent);
  assert.ok(before.usedPercent <= 96, `Overload should stay realistic, got ${before.usedPercent}%`);

  const { nextProcesses, event } = executeCleanup(
    stressed,
    DEFAULT_WATCHDOG_CONFIG,
    'auto',
    '12:30:00'
  );
  assert.ok(event !== null);
  assert.ok(event.freedMb > 0);
  assert.ok(event.afterPercent <= DEFAULT_WATCHDOG_CONFIG.targetPercent || event.terminated.length > 0);

  // Verify no system, whitelisted, or foreground process was stopped
  for (const proc of nextProcesses) {
    if (proc.systemLocked || proc.tier === 'system' || proc.tier === 'whitelisted' || proc.tier === 'foreground') {
      assert.equal(proc.running, true, `Protected process ${proc.packageName} must stay running`);
    }
  }
});

test('auto cleanup does nothing when usage is below threshold', () => {
  const highThresholdConfig = { ...DEFAULT_WATCHDOG_CONFIG, thresholdPercent: 95, targetPercent: 75 };
  const { event } = executeCleanup(INITIAL_PROCESSES, highThresholdConfig, 'auto', '12:31:00');
  assert.equal(event, null);
});

test('custom package validation rejects invalid names, duplicates, and out-of-range RAM', () => {
  assert.equal(validateCustomPackage('invalidpkg', 'Тест', 120, INITIAL_PROCESSES).valid, false);
  assert.equal(validateCustomPackage('ru.dublgis.dgismobile', 'А', 120, INITIAL_PROCESSES).valid, false);
  assert.equal(validateCustomPackage('ru.dublgis.dgismobile', '2ГИС', 5, INITIAL_PROCESSES).valid, false);
  assert.equal(validateCustomPackage('com.yandex.browser', 'Браузер', 200, INITIAL_PROCESSES).valid, false);
  assert.equal(validateCustomPackage('ru.dublgis.dgismobile', '2ГИС Навигация', 240, INITIAL_PROCESSES).valid, true);
});

test('export scripts embed configured threshold, target, interval, and spm8666p1_64_car metadata', () => {
  const customCfg = { ...DEFAULT_WATCHDOG_CONFIG, thresholdPercent: 82, targetPercent: 58, pollIntervalSec: 10 as const };
  const sh = generateShellDaemonScript(customCfg, INITIAL_PROCESSES);
  const java = generateAndroidJavaService(customCfg, INITIAL_PROCESSES);

  assert.ok(sh.includes('THRESHOLD_PCT=82'));
  assert.ok(sh.includes('TARGET_PCT=58'));
  assert.ok(sh.includes('POLL_INTERVAL=10'));
  assert.ok(sh.includes('spm8666p1_64_car'));
  assert.ok(sh.includes('ru.yandex.music'));

  assert.ok(java.includes('THRESHOLD_PERCENT = 82'));
  assert.ok(java.includes('TARGET_PERCENT = 58'));
  assert.ok(java.includes('POLL_INTERVAL_MS = 10000L'));
  assert.ok(java.includes('com.car.swc.mcu'));
});
