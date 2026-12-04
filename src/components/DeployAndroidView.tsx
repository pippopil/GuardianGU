import { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { HEAD_UNIT_PROFILE } from '../engine/deviceData';
import {
  generateAdbInstallCommands,
  generateAndroidJavaService,
  generateShellDaemonScript,
} from '../engine/exportGenerators';
import type { HeadUnitProcess, WatchdogConfig } from '../engine/types';

interface DeployAndroidViewProps {
  config: WatchdogConfig;
  processes: HeadUnitProcess[];
}

type CodeTab = 'shell' | 'java' | 'adb';

const ARCHITECTURE_COMPARISON = [
  {
    name: 'Shell-демон (/proc/meminfo)',
    ram: '0.9–1.2 МБ',
    cpu: '< 0.1%',
    android9: 'Прямой запуск через ADB / init.d / Magisk',
    verdict: 'Рекомендуется для ГУ',
    highlight: true,
  },
  {
    name: 'Pure Java Foreground Service (API 28)',
    ram: '4.2–4.8 МБ',
    cpu: '0.2%',
    android9: 'Устанавливается как обычный APK без root',
    verdict: 'Оптимально без root',
    highlight: true,
  },
  {
    name: 'Обычное Android-приложение (Kotlin + Compose)',
    ram: '48–75 МБ',
    cpu: '1.5–3%',
    android9: 'Тяжёлый UI-рантайм, само нагружает ГУ',
    verdict: 'Избыточно',
    highlight: false,
  },
  {
    name: 'Кроссплатформенный WebView / гибрид',
    ram: '110–180 МБ',
    cpu: '3–6%',
    android9: 'Вытесняет навигатор при 2–4 ГБ ОЗУ',
    verdict: 'Не подходит',
    highlight: false,
  },
];

export function DeployAndroidView({ config, processes }: DeployAndroidViewProps) {
  const [activeTab, setActiveTab] = useState<CodeTab>('shell');
  const [copied, setCopied] = useState(false);

  const shellCode = useMemo(
    () => generateShellDaemonScript(config, processes),
    [config, processes]
  );
  const javaCode = useMemo(
    () => generateAndroidJavaService(config, processes),
    [config, processes]
  );
  const adbCode = useMemo(() => generateAdbInstallCommands(config), [config]);

  const activeContent =
    activeTab === 'shell' ? shellCode : activeTab === 'java' ? javaCode : adbCode;

  const activeFilename =
    activeTab === 'shell'
      ? 'carmem_guard.sh'
      : activeTab === 'java'
        ? 'RamGuardService.java'
        : 'install_spm8666p1_adb.txt';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback copy via textarea if clipboard permission is restricted
      const ta = document.createElement('textarea');
      ta.value = activeContent;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([activeContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeFilename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Architecture RAM Footprint Comparison */}
      <section className="border border-slate-800/90 rounded-lg bg-[#131922] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80">
          <h2 className="text-base font-semibold text-slate-100">
            Почему агент не перегружает ГУ {HEAD_UNIT_PROFILE.model}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Сравнение собственного потребления ОЗУ на Android 9 (API {HEAD_UNIT_PROFILE.apiLevel}) для разных архитектур.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800/70 text-[11px] font-medium text-slate-400">
                <th className="py-3 pl-5 pr-3">Архитектура приложения</th>
                <th className="py-3 px-3 text-right">Своё ОЗУ</th>
                <th className="py-3 px-3 text-right">CPU фон</th>
                <th className="py-3 px-3">Особенности для Android 9</th>
                <th className="py-3 pl-3 pr-5 text-right">Оценка</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-sm">
              {ARCHITECTURE_COMPARISON.map((row) => (
                <tr key={row.name} className="hover:bg-slate-800/30 transition-colors">
                  <td className="py-3 pl-5 pr-3 font-medium text-slate-100">{row.name}</td>
                  <td
                    className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                      row.highlight ? 'text-emerald-400 font-semibold' : 'text-amber-300'
                    }`}
                  >
                    {row.ram}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                    {row.cpu}
                  </td>
                  <td className="py-3 px-3 text-xs text-slate-400">{row.android9}</td>
                  <td
                    className={`py-3 pl-3 pr-5 text-right text-xs font-medium whitespace-nowrap ${
                      row.highlight ? 'text-emerald-400' : 'text-slate-500'
                    }`}
                  >
                    {row.verdict}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dynamic Exported Artifacts */}
      <section className="border border-slate-800/90 rounded-lg bg-[#131922] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Готовые модули для установки на {HEAD_UNIT_PROFILE.model}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
              Сгенерировано под ваши настройки: порог {config.thresholdPercent}% · цель {config.targetPercent}% · опрос {config.pollIntervalSec} с · защищённых пакетов:{' '}
              {
                processes.filter(
                  (p) =>
                    p.systemLocked ||
                    p.tier === 'system' ||
                    p.tier === 'whitelisted' ||
                    (p.tier === 'foreground' && config.protectForeground)
                ).length
              }
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 h-10 px-3.5 text-xs font-medium rounded-md border border-slate-700 bg-slate-800/70 text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  Скопировано
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Скопировать код
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 h-10 px-4 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Скачать {activeFilename}
            </button>
          </div>
        </div>

        {/* Code selector tabs */}
        <div className="px-5 pt-4 flex flex-wrap items-center gap-1">
          <div className="inline-flex items-center gap-1 p-1 bg-[#0B0F14] rounded-md border border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('shell')}
              className={`h-9 px-3.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                activeTab === 'shell'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              carmem_guard.sh (1.1 МБ)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('java')}
              className={`h-9 px-3.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                activeTab === 'java'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              RamGuardService.java (4.6 МБ)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('adb')}
              className={`h-9 px-3.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                activeTab === 'adb'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Команды ADB
            </button>
          </div>
        </div>

        <div className="p-5">
          <pre
            className="w-full overflow-x-auto rounded-md bg-[#090D12] border border-slate-800/90 p-4 text-xs leading-relaxed font-mono text-slate-200 max-h-[460px] overflow-y-auto"
            data-testid="generated-code-block"
          >
            <code>{activeContent}</code>
          </pre>
        </div>
      </section>
    </div>
  );
}
