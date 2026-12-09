'use client';

import { useMemo, useState, type FormEvent } from 'react';
import type { Lot, ProcessFamily, RoastType, Roaster, SustainabilityBadgeId } from '@/lib/types/coffee';
import { ROAST_TYPE_LABELS, SUSTAINABILITY_BADGES } from '@/lib/types/coffee';
import { generateLotId } from '@/lib/data/lotsStore';
import { inferProcessFamily, parseFermentationDays, PROCESS_FAMILY_LABELS } from '@/lib/utils/processPassport';
import { FlavorSlider } from '@/components/coffee/FlavorSlider';

const ROAST_TYPES: RoastType[] = ['filter', 'espresso', 'omni', 'alternative'];

const PROCESS_FAMILY_OPTIONS = Object.entries(PROCESS_FAMILY_LABELS) as [ProcessFamily, string][];

const fieldClasses =
  'w-full rounded-md border border-powder-line bg-surface px-4 py-3 text-sm ' +
  'text-bordeaux placeholder:text-bordeaux-dim focus:border-bordeaux';

interface LotFormState {
  name: string;
  country: string;
  region: string;
  variety: string;
  process: string;
  roastType: RoastType;
  qGrade: string;
  cropYear: string;
  descriptors: string;
  acidity: number;
  sweetness: number;
  body: number;
  bitterness: number;
  farmerName: string;
  farmName: string;
  altitude: string;
  story: string;
  processFamily: ProcessFamily | '';
  fermentationDays: string;
  vessel: string;
  processNote: string;
  sustainabilityBadges: SustainabilityBadgeId[];
  inRoasterCatalog: boolean;
}

// Coffee-level identity/provenance fields (Phase 4.5.9) — the subset of
// LotFormState that also exists on the canonical Coffee entity
// (lib/data/canonicalLotStore.ts's CanonicalCoffee). Used only to seed a
// brand-new Lot's blank Origin step from the Coffee the roaster already
// picked or created earlier in the same wizard (see
// app/dashboard/roaster/new/page.tsx) — never applied when editing an
// existing Lot (toFormState(lot, ...) below ignores this entirely once a
// real `lot` exists). Every field here remains a normal, editable input:
// this only changes the starting value, never locks it — the roaster can
// still consciously diverge a specific Lot's text from its Coffee, same as
// today.
export interface LotOriginDefaults {
  country?: string;
  region?: string;
  variety?: string;
  process?: string;
  cropYear?: string;
  farmerName?: string;
  farmName?: string;
  altitude?: string;
}

function toFormState(lot?: Lot, originDefaults?: LotOriginDefaults): LotFormState {
  if (!lot) {
    return {
      name: '',
      country: originDefaults?.country ?? '',
      region: originDefaults?.region ?? '',
      variety: originDefaults?.variety ?? '',
      process: originDefaults?.process ?? '',
      roastType: 'filter',
      qGrade: '',
      cropYear: originDefaults?.cropYear ?? '',
      descriptors: '',
      acidity: 3,
      sweetness: 3,
      body: 3,
      bitterness: 3,
      farmerName: originDefaults?.farmerName ?? '',
      farmName: originDefaults?.farmName ?? '',
      altitude: originDefaults?.altitude ?? '',
      story: '',
      processFamily: '',
      fermentationDays: '',
      vessel: '',
      processNote: '',
      sustainabilityBadges: [],
      inRoasterCatalog: true,
    };
  }
  const detail = lot.producer.processDetail;
  return {
    name: lot.name,
    country: lot.country,
    region: lot.region,
    variety: lot.variety,
    process: lot.process,
    roastType: lot.roastType,
    qGrade: String(lot.qGrade),
    cropYear: lot.cropYear,
    descriptors: lot.descriptors.join(', '),
    acidity: lot.roasterFlavorProfile.acidity,
    sweetness: lot.roasterFlavorProfile.sweetness,
    body: lot.roasterFlavorProfile.body,
    bitterness: lot.roasterFlavorProfile.bitterness,
    farmerName: lot.producer.farmerName,
    farmName: lot.producer.farmName,
    altitude: lot.producer.altitude,
    story: lot.producer.story,
    // Legacy lots carry only the free-text process word — pre-select the
    // structured family from it as a display hint (one click away instead of
    // a blank select). It is NOT persisted until the roaster touches the
    // section: processTouched gates the write, so an unrelated edit can not
    // silently create a processDetail (Codex review round 1).
    processFamily: detail?.family ?? inferProcessFamily(lot.process) ?? '',
    fermentationDays: detail?.fermentationDays != null ? String(detail.fermentationDays) : '',
    vessel: detail?.vessel ?? '',
    processNote: detail?.roasterNote ?? '',
    sustainabilityBadges: lot.producer.sustainabilityBadges ?? [],
    inRoasterCatalog: lot.inRoasterCatalog,
  };
}

// Creating a brand-new lot walks through 4 steps, origin first — a Q-grader
// can't meaningfully price or grade a lot without already knowing whose
// cherry it is, so Country + Farmer/Station are gated as required before
// the rest of the form unlocks. Editing an existing lot skips the wizard
// entirely and shows every field on one screen: by then the origin data
// already exists and re-walking steps to fix a typo in, say, the Q-Score
// would just be friction.
const STEPS = ['Происхождение', 'О лоте', 'Метрики и вкус', 'История'] as const;

export function LotBuilderForm({
  roaster,
  initialLot,
  initialOrigin,
  onSave,
  onCancel,
  // The "доступен для заказа кофейнями" flag is the roaster's own catalog
  // switch (see Lot.inRoasterCatalog) — this form is also reused by the
  // coffee shop's own "Редактировать карточку лота" screen
  // (app/dashboard/cafe/[lotId]/edit), which must not be able to touch it,
  // per the task's roaster/cafe separation-of-responsibility rule.
  canEditCatalogFlag = true,
  // docs/reports/CAFE_LOT_EDIT_OWNERSHIP_IMPLEMENTATION.md — café does not own Canonical
  // Lot identity, origin, or Taste Intent (docs/reports/CAFE_LOT_EDIT_OWNERSHIP_AUDIT.md).
  // readOnly renders every one of those fields as plain, disabled/view-only
  // content and drops the <form>/submit entirely, so there is no code path
  // left that can call onSave — not "disabled but still wired," genuinely
  // unreachable. Defaults to false: the roaster's own usage of this form
  // (creation wizard + edit page) is completely unaffected by this prop's
  // existence.
  readOnly = false,
}: {
  roaster: Roaster;
  initialLot?: Lot;
  // Only consulted when creating (initialLot is undefined) — see
  // LotOriginDefaults' own comment above.
  initialOrigin?: LotOriginDefaults;
  // Optional because a readOnly render never calls it — there is no
  // submit path in that mode for any caller to wire up.
  onSave?: (lot: Lot) => void;
  onCancel?: () => void;
  canEditCatalogFlag?: boolean;
  readOnly?: boolean;
}) {
  const isCreating = !initialLot;
  const [form, setForm] = useState<LotFormState>(() => toFormState(initialLot, initialOrigin));
  const [step, setStep] = useState(0);
  // The pre-selected family is a display hint for legacy lots, not entered
  // data (Codex review round 1: saving an unrelated edit silently created a
  // processDetail and revealed the passport block). Detail fields and badges
  // are gated separately (Codex review round 2: toggling a badge alone must
  // not persist the suggested family) — each sub-section writes only when
  // itself was touched; an untouched one preserves the existing values, a
  // touched-but-cleared one strips them.
  const [detailTouched, setDetailTouched] = useState(false);
  const [badgesTouched, setBadgesTouched] = useState(false);

  // New lots get a live-generated id as soon as a country is entered;
  // editing an existing lot always keeps its original id.
  const lotId = useMemo(() => {
    if (initialLot) return initialLot.id;
    return form.country.trim() ? generateLotId(roaster, form.country) : null;
  }, [initialLot, roaster, form.country]);

  function update<K extends keyof LotFormState>(key: K, value: LotFormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function updateProcess<K extends 'processFamily' | 'fermentationDays' | 'vessel' | 'processNote'>(
    key: K,
    value: LotFormState[K]
  ) {
    setDetailTouched(true);
    update(key, value);
  }

  function toggleBadge(id: SustainabilityBadgeId) {
    setBadgesTouched(true);
    setForm((prev) => ({
      ...prev,
      sustainabilityBadges: prev.sustainabilityBadges.includes(id)
        ? prev.sustainabilityBadges.filter((existing) => existing !== id)
        : [...prev.sustainabilityBadges, id],
    }));
  }

  const canSave = Boolean(lotId && form.name.trim() && form.country.trim());

  const canLeaveOriginStep = Boolean(
    form.country.trim() && form.farmerName.trim() && form.farmName.trim()
  );
  const canLeaveLotStep = Boolean(form.name.trim());
  const canLeaveMetricsStep = form.qGrade.trim() !== '';

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (readOnly || !lotId) return;

    // Structured "Процесс" block (PRODUCT_BACKLOG.md #3): each sub-section
    // writes only when itself was touched — a fully untouched section keeps
    // the existing values, a touched-but-cleared one strips them, so the
    // read side's hasProcessPassportContent gate hides the card exactly as
    // for seed lots and the form's display pre-select is never persisted
    // without the roaster's own input.
    const processDetail = detailTouched
      ? form.processFamily || form.fermentationDays.trim() || form.vessel.trim() || form.processNote.trim()
        ? {
            family: (form.processFamily || 'other') as ProcessFamily,
            fermentationDays: parseFermentationDays(form.fermentationDays),
            vessel: form.vessel.trim(),
            roasterNote: form.processNote.trim(),
          }
        : undefined
      : initialLot?.producer.processDetail;
    const sustainabilityBadges = badgesTouched
      ? form.sustainabilityBadges.length > 0
        ? form.sustainabilityBadges
        : undefined
      : initialLot?.producer.sustainabilityBadges;

    const lot: Lot = {
      id: lotId,
      roasterId: roaster.id,
      name: form.name.trim(),
      country: form.country.trim(),
      region: form.region.trim(),
      variety: form.variety.trim(),
      process: form.process.trim(),
      cropYear: form.cropYear.trim(),
      qGrade: Number(form.qGrade) || 0,
      roastProfile: initialLot?.roastProfile ?? 'Pure Roast®',
      roastType: form.roastType,
      descriptors: form.descriptors
        .split(',')
        .map((descriptor) => descriptor.trim())
        .filter(Boolean),
      roasterFlavorProfile: {
        acidity: form.acidity,
        sweetness: form.sweetness,
        body: form.body,
        bitterness: form.bitterness,
      },
      producer: {
        farmerName: form.farmerName.trim(),
        farmName: form.farmName.trim(),
        altitude: form.altitude.trim(),
        story: form.story.trim(),
        ...(processDetail ? { processDetail } : {}),
        ...(sustainabilityBadges ? { sustainabilityBadges } : {}),
      },
      inRoasterCatalog: form.inRoasterCatalog,
    };

    onSave?.(lot);
  }

  const showOrigin = !isCreating || step === 0;
  const showLotBasics = !isCreating || step === 1;
  const showMetrics = !isCreating || step === 2;
  const showStory = !isCreating || step === 3;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-10">
      {readOnly && (
        <p className="rounded-md border border-powder-line bg-powder px-4 py-3 text-xs text-bordeaux-dim">
          Эти данные принадлежат обжарщику — кофейня видит их только для
          справки и не может их изменить.
        </p>
      )}
      {isCreating && (
        <div className="flex items-center gap-2" role="tablist" aria-label="Шаги создания лота">
          {STEPS.map((label, i) => (
            <div key={label} className="flex-1 flex flex-col items-center gap-1.5">
              <div
                className={`h-1.5 w-full rounded-full transition-colors ${
                  i <= step ? 'bg-coral-light' : 'bg-powder-line'
                }`}
              />
              <span
                className={`text-[10px] text-center ${i === step ? 'text-bordeaux font-medium' : 'text-bordeaux-dim'}`}
              >
                {label}
              </span>
            </div>
          ))}
        </div>
      )}

      {showOrigin && (
        <div>
          <p className="section-label mb-4">Происхождение</p>
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="lot-country" className="block text-xs text-bordeaux-dim mb-1.5">
                  Страна происхождения *
                </label>
                <input
                  id="lot-country"
                  value={form.country}
                  onChange={(e) => update('country', e.target.value)}
                  placeholder="Ethiopia"
                  required
                  disabled={readOnly}
                  className={`${fieldClasses} disabled:opacity-60`}
                />
              </div>
              <div>
                <label htmlFor="lot-region" className="block text-xs text-bordeaux-dim mb-1.5">
                  Регион
                </label>
                <input
                  id="lot-region"
                  value={form.region}
                  onChange={(e) => update('region', e.target.value)}
                  placeholder="Guji"
                  disabled={readOnly}
                  className={`${fieldClasses} disabled:opacity-60`}
                />
              </div>
            </div>
            <div>
              <label htmlFor="lot-farmer" className="block text-xs text-bordeaux-dim mb-1.5">
                Имя фермера / Кооператив *
              </label>
              <input
                id="lot-farmer"
                value={form.farmerName}
                onChange={(e) => update('farmerName', e.target.value)}
                placeholder="Kochere Cooperative"
                required={isCreating}
                disabled={readOnly}
                className={`${fieldClasses} disabled:opacity-60`}
              />
            </div>
            <div>
              <label htmlFor="lot-farm" className="block text-xs text-bordeaux-dim mb-1.5">
                Ферма / Станция мойки *
              </label>
              <input
                id="lot-farm"
                value={form.farmName}
                onChange={(e) => update('farmName', e.target.value)}
                placeholder="Guji Hambela Washing Station"
                required={isCreating}
                disabled={readOnly}
                className={`${fieldClasses} disabled:opacity-60`}
              />
            </div>
            <div>
              <label htmlFor="lot-altitude" className="block text-xs text-bordeaux-dim mb-1.5">
                Высота произрастания
              </label>
              <input
                id="lot-altitude"
                value={form.altitude}
                onChange={(e) => update('altitude', e.target.value)}
                placeholder="1900–2100 м"
                disabled={readOnly}
                className={`${fieldClasses} disabled:opacity-60`}
              />
            </div>
          </div>
        </div>
      )}

      {showLotBasics && (
        <div>
          <p className="section-label mb-4">О лоте</p>
          <div className="flex flex-col gap-3">
            <div>
              <label htmlFor="lot-name" className="block text-xs text-bordeaux-dim mb-1.5">
                Название лота
              </label>
              <input
                id="lot-name"
                value={form.name}
                onChange={(e) => update('name', e.target.value)}
                placeholder="Ethiopia Guji"
                required
                disabled={readOnly}
                className={`${fieldClasses} disabled:opacity-60`}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="lot-variety" className="block text-xs text-bordeaux-dim mb-1.5">
                  Разновидность
                </label>
                <input
                  id="lot-variety"
                  value={form.variety}
                  onChange={(e) => update('variety', e.target.value)}
                  placeholder="Heirloom"
                  disabled={readOnly}
                  className={`${fieldClasses} disabled:opacity-60`}
                />
              </div>
              <div>
                <label htmlFor="lot-process" className="block text-xs text-bordeaux-dim mb-1.5">
                  Способ обработки
                </label>
                <input
                  id="lot-process"
                  value={form.process}
                  onChange={(e) => update('process', e.target.value)}
                  placeholder="Washed"
                  disabled={readOnly}
                  className={`${fieldClasses} disabled:opacity-60`}
                />
              </div>
            </div>
            <div>
              <label htmlFor="lot-cropyear" className="block text-xs text-bordeaux-dim mb-1.5">
                Год урожая
              </label>
              <input
                id="lot-cropyear"
                value={form.cropYear}
                onChange={(e) => update('cropYear', e.target.value)}
                placeholder="2025/2026"
                disabled={readOnly}
                className={`${fieldClasses} disabled:opacity-60`}
              />
            </div>
            <div>
              <label htmlFor="lot-descriptors" className="block text-xs text-bordeaux-dim mb-1.5">
                Дескрипторы вкуса (через запятую)
              </label>
              <input
                id="lot-descriptors"
                value={form.descriptors}
                onChange={(e) => update('descriptors', e.target.value)}
                placeholder="Peach, Jasmine, Citrus, Honey"
                disabled={readOnly}
                className={`${fieldClasses} disabled:opacity-60`}
              />
            </div>
            <div>
              <span className="block text-xs text-bordeaux-dim mb-2">Назначение обжарки</span>
              <div className="grid grid-cols-4 gap-2">
                {ROAST_TYPES.map((type) => {
                  const checked = form.roastType === type;
                  return (
                    <label
                      key={type}
                      className={`flex items-center justify-center text-center rounded-md border
                                  px-2 py-3 text-xs transition-colors
                                  ${readOnly ? 'cursor-default' : 'cursor-pointer'}
                                  ${checked
                                    ? 'border-coral bg-coral-light/10 text-bordeaux font-medium'
                                    : 'border-powder-line bg-surface text-bordeaux'}
                                  ${readOnly && !checked ? 'opacity-50' : ''}`}
                    >
                      <input
                        type="radio"
                        name="roastType"
                        value={type}
                        checked={checked}
                        onChange={() => update('roastType', type)}
                        disabled={readOnly}
                        className="sr-only"
                      />
                      {ROAST_TYPE_LABELS[type]}
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="section-label mb-4">Процесс и происхождение</p>
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="lot-process-family" className="block text-xs text-ink-400 mb-1.5">
                      Семья обработки
                    </label>
                    <select
                      id="lot-process-family"
                      value={form.processFamily}
                      onChange={(e) => updateProcess('processFamily', e.target.value as ProcessFamily | '')}
                      disabled={readOnly}
                      className={`${fieldClasses} disabled:opacity-60`}
                    >
                      <option value="">Не указано</option>
                      {PROCESS_FAMILY_OPTIONS.map(([family, label]) => (
                        <option key={family} value={family}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="lot-fermentation-days" className="block text-xs text-ink-400 mb-1.5">
                      Длительность ферментации, дней
                    </label>
                    <input
                      id="lot-fermentation-days"
                      inputMode="numeric"
                      value={form.fermentationDays}
                      onChange={(e) => updateProcess('fermentationDays', e.target.value)}
                      placeholder="72"
                      disabled={readOnly}
                      className={`${fieldClasses} disabled:opacity-60`}
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="lot-vessel" className="block text-xs text-ink-400 mb-1.5">
                    Тип ёмкости
                  </label>
                  <input
                    id="lot-vessel"
                    value={form.vessel}
                    onChange={(e) => updateProcess('vessel', e.target.value)}
                    placeholder="Открытый танк / Герметичная ёмкость / GrainPro"
                    disabled={readOnly}
                    className={`${fieldClasses} disabled:opacity-60`}
                  />
                </div>
                <div>
                  <label htmlFor="lot-process-note" className="block text-xs text-ink-400 mb-1.5">
                    Почему мы выбрали этот процесс
                  </label>
                  <textarea
                    id="lot-process-note"
                    rows={3}
                    value={form.processNote}
                    onChange={(e) => updateProcess('processNote', e.target.value)}
                    placeholder="Что этот процесс даёт чашке и почему он важен для истории лота…"
                    disabled={readOnly}
                    className={`${fieldClasses} disabled:opacity-60`}
                  />
                </div>
                <div>
                  <span className="block text-xs text-ink-400 mb-2">
                    Значки прозрачности (заявляются обжарщиком, без независимой проверки)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {SUSTAINABILITY_BADGES.map((badge) => {
                      const checked = form.sustainabilityBadges.includes(badge.id);
                      return (
                        <label
                          key={badge.id}
                          className={`rounded-full border px-3 py-1.5 text-xs transition-colors
                                      ${readOnly ? 'cursor-default' : 'cursor-pointer'}
                                      ${checked
                                        ? 'border-moss-300 bg-moss-100 text-moss-700 font-medium'
                                        : 'border-ink-200 bg-parchment-100 text-ink-700'}
                                      ${readOnly && !checked ? 'opacity-50' : ''}`}
                        >
                          <input
                            type="checkbox"
                            name="sustainabilityBadges"
                            value={badge.id}
                            checked={checked}
                            onChange={() => toggleBadge(badge.id)}
                            disabled={readOnly}
                            className="sr-only"
                          />
                          {badge.label}
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {showMetrics && (
        <div>
          <p className="section-label mb-4">Экспертные метрики</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="lot-qgrade" className="block text-xs text-bordeaux-dim mb-1.5">
                Q-Score
              </label>
              <input
                id="lot-qgrade"
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={form.qGrade}
                onChange={(e) => update('qGrade', e.target.value)}
                placeholder="87.0"
                required
                disabled={readOnly}
                className={`${fieldClasses} disabled:opacity-60`}
              />
            </div>
            {lotId && (
              <div className="flex items-end">
                <p className="text-xs text-bordeaux-dim">
                  ID лота: <span className="data-value text-bordeaux">{lotId}</span>
                </p>
              </div>
            )}
          </div>

          <p className="section-label mt-8 mb-4">Профиль вкуса от обжарщика</p>
          <div className="flex flex-col gap-5">
            <FlavorSlider label="Кислотность" value={form.acidity} onChange={(v) => update('acidity', v)} disabled={readOnly} />
            <FlavorSlider label="Сладость" value={form.sweetness} onChange={(v) => update('sweetness', v)} disabled={readOnly} />
            <FlavorSlider label="Плотность" value={form.body} onChange={(v) => update('body', v)} disabled={readOnly} />
            <FlavorSlider label="Горечь" value={form.bitterness} onChange={(v) => update('bitterness', v)} disabled={readOnly} />
          </div>
        </div>
      )}

      {showStory && (
        <div>
          <label htmlFor="lot-story" className="section-label mb-4 block">
            История происхождения
          </label>
          <textarea
            id="lot-story"
            rows={5}
            value={form.story}
            onChange={(e) => update('story', e.target.value)}
            placeholder="Расскажите о терруаре, фермере и тонкостях обжарки…"
            disabled={readOnly}
            className={`${fieldClasses} disabled:opacity-60`}
          />
        </div>
      )}

      {showStory && canEditCatalogFlag && (
        <div>
          <p className="section-label mb-4">Каталог обжарщика</p>
          <div className="flex items-start justify-between gap-4 rounded-md border border-powder-line bg-surface p-4">
            <div>
              <p className="text-sm text-bordeaux mb-1">Доступен для заказа кофейнями</p>
              <p className="text-xs text-bordeaux-dim">
                Отключите, если лот снят с производства. Кофейни, уже добавившие его в своё меню,
                продолжат его показывать — тумблер только закрывает заказ новых партий.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.inRoasterCatalog}
              aria-label="Доступен для заказа кофейнями"
              onClick={() => update('inRoasterCatalog', !form.inRoasterCatalog)}
              disabled={readOnly}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full
                          transition-colors disabled:opacity-50 ${form.inRoasterCatalog ? 'bg-bordeaux' : 'bg-powder-line'}`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-surface
                            transition-transform ${form.inRoasterCatalog ? 'translate-x-6' : 'translate-x-1'}`}
              />
            </button>
          </div>
        </div>
      )}

      <div className="flex gap-3">
        {isCreating && step > 0 && (
          <button
            type="button"
            onClick={() => setStep((prev) => prev - 1)}
            className="inline-flex items-center justify-center rounded-md border border-powder-line
                       text-bordeaux font-body font-medium text-sm px-6 py-4
                       hover:bg-powder-deep transition-colors"
          >
            ← Назад
          </button>
        )}
        {isCreating && step === 0 && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center rounded-md border border-powder-line
                       text-bordeaux font-body font-medium text-sm px-6 py-4
                       hover:bg-powder-deep transition-colors"
          >
            Отмена
          </button>
        )}
        {!isCreating && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center rounded-md border border-powder-line
                       text-bordeaux font-body font-medium text-sm px-6 py-4
                       hover:bg-powder-deep transition-colors"
          >
            Отмена
          </button>
        )}

        {readOnly ? null : isCreating && step < STEPS.length - 1 ? (
          <button
            type="button"
            onClick={() => setStep((prev) => prev + 1)}
            disabled={
              (step === 0 && !canLeaveOriginStep) ||
              (step === 1 && !canLeaveLotStep) ||
              (step === 2 && !canLeaveMetricsStep)
            }
            className="flex-1 inline-flex items-center justify-center rounded-md bg-bordeaux
                       text-surface font-body font-medium text-sm px-6 py-4
                       hover:bg-bordeaux-deep transition-colors disabled:opacity-40 disabled:pointer-events-none"
          >
            Далее →
          </button>
        ) : (
          <button
            type="submit"
            disabled={!canSave}
            className="flex-1 inline-flex items-center justify-center rounded-md bg-bordeaux
                       text-surface font-body font-medium text-sm px-6 py-4
                       hover:bg-bordeaux-deep transition-colors disabled:opacity-40 disabled:pointer-events-none"
          >
            {initialLot ? 'Сохранить изменения' : 'Создать паспорт лота'}
          </button>
        )}
      </div>
    </form>
  );
}
