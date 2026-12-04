import { ArrowRight, Flame, RotateCcw, Shield, Trash2 } from 'lucide-react';
import { computeKillScore, isProcessKillable } from '../engine/ramEngine';
import type {
  CleanupEvent,
  DaemonMode,
  HeadUnitProcess,
  MemorySnapshot,
  PollIntervalSec,
  RamHistoryPoint,
  WatchdogConfig,
} from '../engine/types';
import { MemoryChart } from './MemoryChart';

interface MonitorViewProps {
  snapshot: MemorySnapshot;
  config: WatchdogConfig;
  processes: HeadUnitProcess[];
  history: RamHistoryPoint[];
  logs: CleanupEvent[];
  onUpdateConfig: (patch: Partial<WatchdogConfig>) => void;
  onManualClean: () => void;
  onInjectOverload: () => void;
  onRestoreBackground: () => void;
  onKillProcess: (id: string) => void;
  onToggleWhitelist: (id: string) => void;
  onOpenProcessesTab: () => void;
  onClearLogs: () => void;
}

const POLL_OPTIONS: PollIntervalSec[] = [3, 5, 10, 15];

function formatMb(mb: number): string {
  return `${Math.round(mb).toLocaleString('ru-RU')} МБ`;
}

export function MonitorView({
  snapshot,
  config,
  processes,
  history,
  logs,
  onUpdateConfig,
  onManualClean,
  onInjectOverload,
  onRestoreBackground,
  onKillProcess,
  onToggleWhitelist,
  onOpenProcessesTab,
  onClearLogs,
}: MonitorViewProps) {
  const statusMeta =
    snapshot.status === 'critical'
      ? { label: 'Превышен порог', color: 'text-red-400' }
      : snapshot.status === 'warning'
        ? { label: 'Близко к порогу', color: 'text-amber-400' }
        : { label: 'Норма', color: 'text-emerald-400' };

  const total = snapshot.totalRamMb || 1;
  const segKernelPct = (snapshot.kernelReservedMb / total) * 100;
  const segSystemPct = (snapshot.systemProcessesMb / total) * 100;
  const segProtectedPct = (snapshot.protectedAppsMb / total) * 100;
  const segBgPct = (snapshot.backgroundHogsMb / total) * 100;

  const topCandidates = processes
    .filter((p) => isProcessKillable(p, config.protectForeground))
    .sort(
      (a, b) =>
        computeKillScore(b, config.protectForeground) -
        computeKillScore(a, config.protectForeground)
    )
    .slice(0, 5);

  const stoppedBgCount = processes.filter(
    (p) => !p.running && !p.systemLocked && p.tier === 'background'
  ).length;

  const handleThresholdChange = (nextThreshold: number) => {
    const clampedThreshold = Math.max(50, Math.min(95, nextThreshold));
    const maxTarget = clampedThreshold - 8;
    const nextTarget = Math.min(config.targetPercent, maxTarget);
    onUpdateConfig({
      thresholdPercent: clampedThreshold,
      targetPercent: Math.max(35, nextTarget),
    });
  };

  return (
    <div className="space-y-6">
      {/* 4-column flat KPI strip */}
      <section
        aria-label="Сводка оперативной памяти"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-slate-800/90 rounded-lg bg-[#131922] divide-y sm:divide-y-0 sm:divide-x divide-slate-800/80"
      >
        <div className="p-5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-400">Загрузка ОЗУ ГУ</span>
            <span className={`text-xs font-medium ${statusMeta.color}`}>{statusMeta.label}</span>
          </div>
          <div
            className="mt-2 text-3xl font-semibold tracking-tight font-mono tabular-nums text-slate-50"
            data-testid="ram-used-percent"
          >
            {snapshot.usedPercent.toFixed(1)}%
          </div>
          <div className="mt-1.5 text-xs text-slate-400 font-mono tabular-nums">
            {formatMb(snapshot.usedMb)} / {formatMb(snapshot.totalRamMb)}
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-400">Доступно к освобождению</span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {snapshot.killableCount} фоновых
            </span>
          </div>
          <div className="mt-2 text-3xl font-semibold tracking-tight font-mono tabular-nums text-slate-50">
            {formatMb(snapshot.reclaimableMb)}
          </div>
          <div className="mt-1.5 text-xs text-slate-400 font-mono tabular-nums">
            Свободно сейчас: {formatMb(snapshot.freeMb)}
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-400">Расход самого агента</span>
            <span className="text-xs text-emerald-400 font-medium">Минимальный</span>
          </div>
          <div
            className="mt-2 text-3xl font-semibold tracking-tight font-mono tabular-nums text-slate-50"
            data-testid="agent-footprint"
          >
            {snapshot.ownFootprintMb.toFixed(1)} МБ
          </div>
          <div className="mt-1.5 text-xs text-slate-400 font-mono tabular-nums">
            {snapshot.ownFootprintPercent.toFixed(2)}% от ОЗУ ·{' '}
            {config.daemonMode === 'shell' ? 'Shell /proc' : 'Java API 28'}
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-400">Сторожевой таймер</span>
            <span
              className={`text-xs font-medium ${
                config.autoCleanEnabled ? 'text-emerald-400' : 'text-slate-400'
              }`}
            >
              {config.autoCleanEnabled ? 'Автоактивен' : 'Ручной режим'}
            </span>
          </div>
          <div className="mt-2 text-3xl font-semibold tracking-tight font-mono tabular-nums text-slate-50">
            {config.thresholdPercent}% → {config.targetPercent}%
          </div>
          <div className="mt-1.5 text-xs text-slate-400 font-mono tabular-nums">
            Опрос каждые {config.pollIntervalSec} с · Защита MCU и камеры
          </div>
        </div>
      </section>

      {/* Main focal anchor: Live chart + Watchdog controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section
          aria-labelledby="chart-heading"
          className="lg:col-span-8 border border-slate-800/90 rounded-lg bg-[#131922] p-5 flex flex-col justify-between"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800/70">
              <div>
                <h2 id="chart-heading" className="text-base font-semibold text-slate-100">
                  Динамика ОЗУ в реальном времени
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  При пересечении порога {config.thresholdPercent}% демон закрывает только некритичные фоновые процессы до цели {config.targetPercent}%.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onInjectOverload}
                  className="inline-flex items-center gap-1.5 h-10 px-3.5 text-xs font-medium rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-500"
                >
                  <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                  Тест перегрузки
                </button>
                {stoppedBgCount > 0 && (
                  <button
                    type="button"
                    onClick={onRestoreBackground}
                    className="inline-flex items-center gap-1.5 h-10 px-3.5 text-xs font-medium rounded-md border border-slate-700 bg-slate-800/70 text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-500"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Вернуть фоновые ({stoppedBgCount})
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4">
              <MemoryChart
                history={history}
                thresholdPercent={config.thresholdPercent}
                targetPercent={config.targetPercent}
              />
            </div>
          </div>

          {/* Stacked Memory Distribution Bar */}
          <div className="mt-5 pt-4 border-t border-slate-800/70">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
              <span>Структура распределения ОЗУ ({formatMb(snapshot.totalRamMb)})</span>
              <span className="font-mono tabular-nums text-slate-300">
                Агент: {snapshot.ownFootprintMb.toFixed(1)} МБ ({snapshot.ownFootprintPercent.toFixed(2)}%)
              </span>
            </div>
            <div
              className="w-full h-3 rounded-sm bg-slate-900 overflow-hidden flex"
              role="presentation"
            >
              <div
                style={{ width: `${segKernelPct}%` }}
                className="bg-slate-500 h-full"
                title={`Ядро Android 9: ${formatMb(snapshot.kernelReservedMb)}`}
              />
              <div
                style={{ width: `${segSystemPct}%` }}
                className="bg-blue-600 h-full"
                title={`Система ГУ (MCU/Камера/BT): ${formatMb(snapshot.systemProcessesMb)}`}
              />
              <div
                style={{ width: `${segProtectedPct}%` }}
                className="bg-emerald-600 h-full"
                title={`Навигация и белый список: ${formatMb(snapshot.protectedAppsMb)}`}
              />
              <div
                style={{ width: `${segBgPct}%` }}
                className="bg-amber-500 h-full"
                title={`Некритичные фоновые: ${formatMb(snapshot.backgroundHogsMb)}`}
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-400 font-mono tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 bg-slate-500 rounded-xs inline-block" aria-hidden="true" />
                Ядро {formatMb(snapshot.kernelReservedMb)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 bg-blue-600 rounded-xs inline-block" aria-hidden="true" />
                Система ГУ {formatMb(snapshot.systemProcessesMb)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 bg-emerald-600 rounded-xs inline-block" aria-hidden="true" />
                Защищённые {formatMb(snapshot.protectedAppsMb)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 bg-amber-500 rounded-xs inline-block" aria-hidden="true" />
                Фон (очищаемые) {formatMb(snapshot.backgroundHogsMb)}
              </span>
            </div>
          </div>
        </section>

        {/* Watchdog Threshold & Low-Footprint Controls */}
        <section
          aria-labelledby="controls-heading"
          className="lg:col-span-4 border border-slate-800/90 rounded-lg bg-[#131922] p-5 flex flex-col justify-between gap-5"
        >
          <div className="space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800/70">
              <h2 id="controls-heading" className="text-base font-semibold text-slate-100">
                Параметры автоочистки
              </h2>
              <button
                type="button"
                role="switch"
                aria-checked={config.autoCleanEnabled}
                aria-label="Автоматическая очистка ОЗУ"
                onClick={() => onUpdateConfig({ autoCleanEnabled: !config.autoCleanEnabled })}
                className={`h-9 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-500 ${
                  config.autoCleanEnabled
                    ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40'
                    : 'bg-slate-800 text-slate-400 border border-slate-700'
                }`}
              >
                {config.autoCleanEnabled ? 'Включена' : 'Выключена'}
              </button>
            </div>

            {/* Threshold slider */}
            <div>
              <div className="flex items-center justify-between text-xs mb-2">
                <label htmlFor="threshold-range" className="font-medium text-slate-200">
                  Порог срабатывания ОЗУ
                </label>
                <span className="font-mono tabular-nums text-red-400 font-semibold">
                  {config.thresholdPercent}% ({Math.round((config.thresholdPercent / 100) * config.totalRamMb)} МБ)
                </span>
              </div>
              <input
                id="threshold-range"
                type="range"
                min={50}
                max={95}
                step={1}
                value={config.thresholdPercent}
                onChange={(e) => handleThresholdChange(Number(e.target.value))}
                className="w-full h-2 cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-slate-500 font-mono tabular-nums mt-1">
                <span>50%</span>
                <span>75%</span>
                <span>95%</span>
              </div>
            </div>

            {/* Target hysteresis slider */}
            <div>
              <div className="flex items-center justify-between text-xs mb-2">
                <label htmlFor="target-range" className="font-medium text-slate-200">
                  Цель после очистки (гистерезис)
                </label>
                <span className="font-mono tabular-nums text-emerald-400 font-semibold">
                  {config.targetPercent}%
                </span>
              </div>
              <input
                id="target-range"
                type="range"
                min={35}
                max={Math.max(40, config.thresholdPercent - 8)}
                step={1}
                value={config.targetPercent}
                onChange={(e) => onUpdateConfig({ targetPercent: Number(e.target.value) })}
                className="w-full h-2 cursor-pointer"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Исключает частые циклы очистки: закрывает ровно столько фоновых приложений, сколько нужно до {config.targetPercent}%.
              </p>
            </div>

            {/* Polling interval segmented control */}
            <div>
              <span className="block text-xs font-medium text-slate-200 mb-2">
                Интервал опроса /proc/meminfo
              </span>
              <div className="grid grid-cols-4 gap-1 p-1 bg-[#0B0F14] rounded-md border border-slate-800">
                {POLL_OPTIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onUpdateConfig({ pollIntervalSec: sec })}
                    className={`h-9 text-xs font-mono tabular-nums rounded-sm transition-colors whitespace-nowrap ${
                      config.pollIntervalSec === sec
                        ? 'bg-blue-600 text-white font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sec} с
                  </button>
                ))}
              </div>
            </div>

            {/* Agent architecture mode */}
            <div>
              <span className="block text-xs font-medium text-slate-200 mb-2">
                Режим агента на Android 9
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0F14] rounded-md border border-slate-800">
                {(
                  [
                    { id: 'shell', label: 'Shell · 1.1 МБ' },
                    { id: 'java_service', label: 'Java · 4.6 МБ' },
                  ] as { id: DaemonMode; label: string }[]
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onUpdateConfig({ daemonMode: mode.id })}
                    className={`h-9 px-2 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                      config.daemonMode === mode.id
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Foreground protection toggle */}
            <label className="flex items-start gap-3 pt-1 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={config.protectForeground}
                onChange={(e) => onUpdateConfig({ protectForeground: e.target.checked })}
                className="mt-0.5 w-4 h-4 rounded border-slate-600 bg-slate-900 accent-blue-600"
              />
              <span className="text-xs text-slate-300 leading-relaxed">
                Не закрывать активное окно на экране водителя (например, Яндекс Навигатор)
              </span>
            </label>
          </div>

          <button
            type="button"
            onClick={onManualClean}
            disabled={snapshot.killableCount === 0}
            className="w-full h-11 px-4 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-400"
          >
            Очистить некритичные процессы ({formatMb(snapshot.reclaimableMb)})
          </button>
        </section>
      </div>

      {/* Bottom Split: Top kill candidates + Cleanup Audit Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section
          aria-labelledby="hogs-heading"
          className="lg:col-span-7 border border-slate-800/90 rounded-lg bg-[#131922]"
        >
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-800/80">
            <div>
              <h2 id="hogs-heading" className="text-base font-semibold text-slate-100">
                Очередь очистки (некритичные процессы)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Сортировка по весу: объём ОЗУ + время простоя + скорость утечки памяти.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenProcessesTab}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap shrink-0 h-9 px-2"
            >
              Все процессы
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {topCandidates.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-medium text-slate-200">
                Активных некритичных «пожирателей» ОЗУ нет
              </p>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                Все фоновые процессы остановлены или добавлены в белый список. Системные службы ГУ и навигация работают штатно.
              </p>
              {stoppedBgCount > 0 && (
                <button
                  type="button"
                  onClick={onRestoreBackground}
                  className="mt-4 h-10 px-4 text-xs font-medium rounded-md border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 transition-colors"
                >
                  Запустить фоновые приложения для теста
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800/70 text-[11px] font-medium text-slate-400">
                    <th className="py-2.5 pl-5 pr-3">Приложение</th>
                    <th className="py-2.5 px-3 text-right">ОЗУ</th>
                    <th className="py-2.5 px-3 text-right">Простой</th>
                    <th className="py-2.5 px-3 text-right">Приоритет</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">Действие</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-sm">
                  {topCandidates.map((proc) => {
                    const score = computeKillScore(proc, config.protectForeground);
                    return (
                      <tr key={proc.id} className="hover:bg-slate-800/35 transition-colors">
                        <td className="py-3 pl-5 pr-3">
                          <div className="font-medium text-slate-100 leading-snug">{proc.label}</div>
                          <div className="text-xs text-slate-500 font-mono truncate max-w-[230px]">
                            {proc.packageName}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-300 whitespace-nowrap">
                          {Math.round(proc.memoryMb)} МБ
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          {proc.idleMinutes} мин
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                          {score}
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onToggleWhitelist(proc.id)}
                              aria-label={`Добавить ${proc.label} в белый список`}
                              title="Добавить в белый список"
                              className="h-9 px-2.5 rounded-md text-xs text-slate-300 border border-slate-700 hover:bg-slate-800 transition-colors inline-flex items-center gap-1"
                            >
                              <Shield className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                              Защита
                            </button>
                            <button
                              type="button"
                              onClick={() => onKillProcess(proc.id)}
                              aria-label={`Закрыть ${proc.label}`}
                              className="h-9 px-2.5 rounded-md text-xs text-red-300 border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 transition-colors inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Закрыть
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Cleanup History Log */}
        <section
          aria-labelledby="log-heading"
          className="lg:col-span-5 border border-slate-800/90 rounded-lg bg-[#131922]"
        >
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-800/80">
            <div>
              <h2 id="log-heading" className="text-base font-semibold text-slate-100">
                Журнал срабатываний
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                История автоматических и ручных очисток ОЗУ
              </p>
            </div>
            {logs.length > 0 && (
              <button
                type="button"
                onClick={onClearLogs}
                className="text-xs text-slate-400 hover:text-slate-200 h-9 px-2 whitespace-nowrap shrink-0"
              >
                Очистить
              </button>
            )}
          </div>

          {logs.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-medium text-slate-300">Срабатываний пока не было</p>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                {snapshot.usedPercent >= config.thresholdPercent
                  ? `Загрузка достигла порога ${config.thresholdPercent}%. Ожидается автоматическая очистка или запустите её вручную.`
                  : `Загрузка ОЗУ (${snapshot.usedPercent.toFixed(1)}%) ниже порога ${config.thresholdPercent}%. Нажмите «Тест перегрузки», чтобы проверить автоматическое освобождение памяти.`}
              </p>
            </div>
          ) : (
            <ul
              className="divide-y divide-slate-800/60 max-h-[360px] overflow-y-auto"
              data-testid="cleanup-log-list"
            >
              {logs.map((entry) => (
                <li key={entry.id} className="px-5 py-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono tabular-nums text-slate-400">
                      {entry.timestamp} · {entry.trigger === 'auto' ? 'Автоочистка' : 'Вручную'}
                    </span>
                    <span className="font-mono tabular-nums text-emerald-400 font-medium">
                      −{entry.freedMb} МБ ({entry.beforePercent.toFixed(1)}% → {entry.afterPercent.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                    Закрыто: {entry.terminated.map((t) => `${t.label} (${t.freedMb} МБ)`).join(', ')}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
