import { useState } from 'react';
import { Cpu } from 'lucide-react';
import { HEAD_UNIT_PROFILE } from '../engine/deviceData';
import type { RamCapacityMb } from '../engine/types';

interface DeviceProfileViewProps {
  totalRamMb: RamCapacityMb;
  onChangeRamCapacity: (ram: RamCapacityMb) => void;
}

const RAM_TIERS: { value: RamCapacityMb; label: string; note: string }[] = [
  { value: 2048, label: '2 ГБ ОЗУ', note: 'Базовая версия MT8666 (требуется порог 75–80%)' },
  { value: 3072, label: '3 ГБ ОЗУ', note: 'Средняя комплектация' },
  { value: 4096, label: '4 ГБ ОЗУ', note: 'Стандартная конфигурация HIGH.Car_Y' },
  { value: 6144, label: '6 ГБ ОЗУ', note: 'Расширенная конфигурация' },
];

export function DeviceProfileView({
  totalRamMb,
  onChangeRamCapacity,
}: DeviceProfileViewProps) {
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const specs = [
    { label: 'Название устройства', value: HEAD_UNIT_PROFILE.deviceName, mono: true },
    { label: 'Модель и оборудование', value: HEAD_UNIT_PROFILE.model, mono: true },
    { label: 'Аппаратная платформа', value: HEAD_UNIT_PROFILE.socPlatform, mono: false },
    {
      label: 'Операционная система',
      value: `${HEAD_UNIT_PROFILE.androidVersion} · API ${HEAD_UNIT_PROFILE.apiLevel}`,
      mono: false,
    },
    { label: 'Номер сборки прошивки', value: HEAD_UNIT_PROFILE.buildNumber, mono: true },
    { label: 'MAC-адрес Wi-Fi', value: HEAD_UNIT_PROFILE.wifiMac, mono: true },
    { label: 'Адрес Bluetooth', value: HEAD_UNIT_PROFILE.bluetoothMac, mono: true },
    { label: 'Статус SIM-карты', value: HEAD_UNIT_PROFILE.simStatus, mono: false },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Hardware Spec Sheet */}
        <section className="lg:col-span-7 border border-slate-800/90 rounded-lg bg-[#131922] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800/80">
            <h2 className="text-base font-semibold text-slate-100">
              Параметры установленного ГУ автомобиля
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Данные извлечены из прикреплённых экранов «О телефоне» вашего головного устройства.
            </p>
          </div>
          <dl className="divide-y divide-slate-800/60">
            {specs.map((item) => (
              <div
                key={item.label}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
              >
                <dt className="text-xs text-slate-400">{item.label}</dt>
                <dd
                  className={`text-sm text-slate-100 break-all ${
                    item.mono ? 'font-mono tabular-nums' : 'font-medium'
                  }`}
                >
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Physical RAM Tier Selector */}
        <section className="lg:col-span-5 border border-slate-800/90 rounded-lg bg-[#131922] p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Объём физической ОЗУ ГУ
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              Платформа spm8666p1_64_car (HIGH.Car_Y) выпускается в нескольких ревизиях памяти. Выберите объём вашего устройства для точного расчёта порогов.
            </p>
          </div>

          <div className="space-y-2" role="radiogroup" aria-label="Объём ОЗУ ГУ">
            {RAM_TIERS.map((tier) => {
              const selected = totalRamMb === tier.value;
              return (
                <button
                  key={tier.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChangeRamCapacity(tier.value)}
                  className={`w-full text-left px-4 py-3 rounded-md border transition-colors ${
                    selected
                      ? 'border-blue-500 bg-blue-600/15 text-slate-50'
                      : 'border-slate-800 bg-[#0B0F14] text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold font-mono tabular-nums">
                      {tier.label}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-400">
                      {tier.value} МБ
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">{tier.note}</div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Original Attached Head Unit Photos */}
      <section className="border border-slate-800/90 rounded-lg bg-[#131922] p-5">
        <div className="pb-4 border-b border-slate-800/80">
          <h2 className="text-base font-semibold text-slate-100">
            Исходные снимки параметров ГУ
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Загруженные фотографии раздела «О телефоне» устройства spm8666p1_64_car.
          </p>
        </div>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-6">
          {HEAD_UNIT_PROFILE.photos.map((photo) => (
            <figure
              key={photo.id}
              className="border border-slate-800 rounded-md bg-[#0B0F14] overflow-hidden"
            >
              {failedImages[photo.id] ? (
                <div className="h-72 flex flex-col items-center justify-center gap-2 text-slate-500 px-4 text-center">
                  <Cpu className="w-8 h-8 text-slate-600" aria-hidden="true" />
                  <span className="text-xs">{photo.caption}</span>
                </div>
              ) : (
                <img
                  src={photo.src}
                  alt={photo.caption}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedImages((prev) => ({ ...prev, [photo.id]: true }))
                  }
                  className="w-full h-80 object-contain bg-[#070A0E]"
                />
              )}
              <figcaption className="px-4 py-3 text-xs text-slate-400 border-t border-slate-800/80">
                {photo.caption}
              </figcaption>
            </figure>
          ))}
        </div>
      </section>
    </div>
  );
}
