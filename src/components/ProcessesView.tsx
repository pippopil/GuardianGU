import { useState, type FormEvent } from 'react';
import { Lock, Play, Plus, Search, Shield, ShieldOff, Trash2 } from 'lucide-react';
import { computeKillScore, validateCustomPackage } from '../engine/ramEngine';
import type { HeadUnitProcess, ProcessTier } from '../engine/types';

interface ProcessesViewProps {
  processes: HeadUnitProcess[];
  protectForeground: boolean;
  onToggleWhitelist: (id: string) => void;
  onKillProcess: (id: string) => void;
  onRestartProcess: (id: string) => void;
  onAddCustomProcess: (proc: HeadUnitProcess) => void;
}

type FilterKey = 'all' | 'background' | 'protected' | 'system';

const FILTER_LABELS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Все процессы' },
  { key: 'background', label: 'Некритичные' },
  { key: 'protected', label: 'Защищённые' },
  { key: 'system', label: 'Системные ГУ' },
];

function getTierDescription(proc: HeadUnitProcess, protectForeground: boolean): {
  text: string;
  className: string;
} {
  if (!proc.running) {
    return { text: 'Остановлен', className: 'text-slate-500' };
  }
  if (proc.systemLocked || proc.tier === 'system') {
    return { text: 'Ядро ГУ (неприкосновенно)', className: 'text-blue-400' };
  }
  if (proc.tier === 'whitelisted') {
    return { text: 'Белый список', className: 'text-emerald-400' };
  }
  if (proc.tier === 'foreground') {
    return protectForeground
      ? { text: 'Активно на экране', className: 'text-emerald-400' }
      : { text: 'Экран (без защиты)', className: 'text-amber-400' };
  }
  return { text: 'Кандидат на закрытие', className: 'text-amber-400' };
}

export function ProcessesView({
  processes,
  protectForeground,
  onToggleWhitelist,
  onKillProcess,
  onRestartProcess,
  onAddCustomProcess,
}: ProcessesViewProps) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [query, setQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  const [newLabel, setNewLabel] = useState('');
  const [newPackage, setNewPackage] = useState('');
  const [newMemoryMb, setNewMemoryMb] = useState('180');
  const [newTier, setNewTier] = useState<'background' | 'whitelisted'>('background');
  const [formError, setFormError] = useState<string | null>(null);

  const filtered = processes
    .filter((proc) => {
      if (filter === 'system') return proc.systemLocked || proc.tier === 'system';
      if (filter === 'protected')
        return proc.tier === 'whitelisted' || (proc.tier === 'foreground' && protectForeground);
      if (filter === 'background') return !proc.systemLocked && proc.tier === 'background';
      return true;
    })
    .filter((proc) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return (
        proc.label.toLowerCase().includes(q) ||
        proc.packageName.toLowerCase().includes(q) ||
        proc.category.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (a.running !== b.running) return a.running ? -1 : 1;
      return b.memoryMb - a.memoryMb;
    });

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsedMem = Number(newMemoryMb);
    const check = validateCustomPackage(newPackage, newLabel, parsedMem, processes);
    if (!check.valid) {
      setFormError(check.error ?? 'Проверьте введённые данные.');
      return;
    }

    const tier: ProcessTier = newTier;
    const created: HeadUnitProcess = {
      id: `custom-${Date.now()}`,
      packageName: newPackage.trim(),
      label: newLabel.trim(),
      category: 'Пользовательское',
      tier,
      systemLocked: false,
      memoryMb: Math.round(parsedMem),
      baseMemoryMb: Math.round(parsedMem),
      leakRateMbPerTick: tier === 'background' ? 2.0 : 0.4,
      idleMinutes: tier === 'background' ? 15 : 0,
      running: true,
      criticalReason:
        tier === 'whitelisted'
          ? 'Добавлено пользователем в белый список'
          : 'Пользовательское фоновое приложение — можно закрывать при нехватке ОЗУ',
    };

    onAddCustomProcess(created);
    setNewLabel('');
    setNewPackage('');
    setNewMemoryMb('180');
    setNewTier('background');
    setFormError(null);
    setShowAddForm(false);
  };

  return (
    <div className="space-y-6">
      {/* Filter toolbar & Add button */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-slate-800/90 rounded-lg bg-[#131922] p-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0B0F14] rounded-md border border-slate-800">
          {FILTER_LABELS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`h-9 px-3.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.key
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1 sm:w-64">
            <Search
              className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <label htmlFor="process-search" className="sr-only">
              Поиск процессов
            </label>
            <input
              id="process-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск по пакету или имени..."
              className="w-full h-10 pl-9 pr-3 text-sm bg-[#0B0F14] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setShowAddForm((prev) => !prev);
              setFormError(null);
            }}
            aria-expanded={showAddForm}
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Добавить свой пакет
          </button>
        </div>
      </div>

      {/* Add custom Android package form */}
      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          noValidate
          className="border border-slate-700/90 rounded-lg bg-[#131922] p-5 space-y-4"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Добавить приложение с вашего ГУ в правила отбора
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Добавленный пакет попадёт в симуляцию и автоматически включится в экспортируемые скрипты для Android 9.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="custom-label" className="block text-xs font-medium text-slate-300 mb-1.5">
                Название приложения
              </label>
              <input
                id="custom-label"
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Например: 2ГИС"
                className="w-full h-10 px-3 text-sm bg-[#0B0F14] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label htmlFor="custom-pkg" className="block text-xs font-medium text-slate-300 mb-1.5">
                Android-пакет
              </label>
              <input
                id="custom-pkg"
                type="text"
                value={newPackage}
                onChange={(e) => setNewPackage(e.target.value)}
                placeholder="ru.dublgis.dgismobile"
                className="w-full h-10 px-3 text-sm font-mono bg-[#0B0F14] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label htmlFor="custom-ram" className="block text-xs font-medium text-slate-300 mb-1.5">
                Оценка ОЗУ (МБ)
              </label>
              <input
                id="custom-ram"
                type="number"
                min={10}
                max={1500}
                value={newMemoryMb}
                onChange={(e) => setNewMemoryMb(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-[#0B0F14] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label htmlFor="custom-tier" className="block text-xs font-medium text-slate-300 mb-1.5">
                Правило обработки
              </label>
              <select
                id="custom-tier"
                value={newTier}
                onChange={(e) => setNewTier(e.target.value as 'background' | 'whitelisted')}
                className="w-full h-10 px-3 text-sm bg-[#0B0F14] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-blue-500"
              >
                <option value="background">Некритичное (можно закрывать)</option>
                <option value="whitelisted">Белый список (защищать)</option>
              </select>
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-xs text-red-400 font-medium">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setFormError(null);
              }}
              className="h-10 px-4 text-xs font-medium rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 transition-colors"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="h-10 px-4 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors"
            >
              Сохранить правило
            </button>
          </div>
        </form>
      )}

      {/* Full Process Table */}
      <section className="border border-slate-800/90 rounded-lg bg-[#131922] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Матрица критичности процессов Android 9
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Системные службы spm8666p1_64_car (MCU/SWC, камера заднего вида, Bluetooth, DSP) заблокированы от закрытия на уровне правил.
            </p>
          </div>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            Показано {filtered.length} из {processes.length}
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm font-medium text-slate-300">По запросу ничего не найдено</p>
            <button
              type="button"
              onClick={() => {
                setFilter('all');
                setQuery('');
              }}
              className="mt-3 h-9 px-3.5 text-xs font-medium rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800"
            >
              Сбросить фильтры
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse" data-testid="processes-table">
              <thead>
                <tr className="border-b border-slate-800/70 text-[11px] font-medium text-slate-400">
                  <th className="py-3 pl-5 pr-3">Процесс и пакет</th>
                  <th className="py-3 px-3">Классификация</th>
                  <th className="py-3 px-3">Назначение</th>
                  <th className="py-3 px-3 text-right">ОЗУ</th>
                  <th className="py-3 px-3 text-right">Приоритет</th>
                  <th className="py-3 pl-3 pr-5 text-right">Управление</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-sm">
                {filtered.map((proc) => {
                  const status = getTierDescription(proc, protectForeground);
                  const score = computeKillScore(proc, protectForeground);

                  return (
                    <tr
                      key={proc.id}
                      className={`hover:bg-slate-800/35 transition-colors ${
                        !proc.running ? 'opacity-65' : ''
                      }`}
                    >
                      <td className="py-3 pl-5 pr-3">
                        <div className="font-medium text-slate-100">{proc.label}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          {proc.packageName} · {proc.category}
                        </div>
                      </td>
                      <td className={`py-3 px-3 text-xs font-medium whitespace-nowrap ${status.className}`}>
                        {status.text}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-400 max-w-xs">
                        {proc.criticalReason}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                        {proc.running ? `${Math.round(proc.memoryMb)} МБ` : '0 МБ'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {score > 0 ? score : '—'}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        {proc.systemLocked ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                            Защита ядра
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            {proc.tier !== 'foreground' && (
                              <button
                                type="button"
                                onClick={() => onToggleWhitelist(proc.id)}
                                aria-label={
                                  proc.tier === 'whitelisted'
                                    ? `Снять защиту с ${proc.label}`
                                    : `Защитить ${proc.label}`
                                }
                                className="h-9 px-2.5 rounded-md text-xs border border-slate-700 text-slate-300 hover:bg-slate-800 transition-colors inline-flex items-center gap-1"
                              >
                                {proc.tier === 'whitelisted' ? (
                                  <>
                                    <ShieldOff className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                                    Снять защиту
                                  </>
                                ) : (
                                  <>
                                    <Shield className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                                    В белый список
                                  </>
                                )}
                              </button>
                            )}

                            {proc.running ? (
                              <button
                                type="button"
                                onClick={() => onKillProcess(proc.id)}
                                aria-label={`Закрыть процесс ${proc.label}`}
                                className="h-9 px-2.5 rounded-md text-xs text-red-300 border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 transition-colors inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Закрыть
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onRestartProcess(proc.id)}
                                aria-label={`Запустить процесс ${proc.label}`}
                                className="h-9 px-2.5 rounded-md text-xs text-slate-200 border border-slate-700 bg-slate-800 hover:bg-slate-700 transition-colors inline-flex items-center gap-1"
                              >
                                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                                Запустить
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
