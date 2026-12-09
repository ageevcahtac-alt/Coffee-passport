'use client';

import { useState } from 'react';
import type {
  BodyTexture,
  DefectId,
  DrinkCategory,
  FlavorSubDescriptors,
  SensoryEvaluationValues,
  SensoryTagId,
} from '@/lib/types/coffee';
import { HOME_GRINDER_MODELS } from '@/lib/types/coffee';
import { RatingInput } from './RatingInput';
import { SensoryTagPicker } from './SensoryTagPicker';
import { FlavorSlider } from './FlavorSlider';
import { BodyTextureSelector } from './BodyTextureSelector';
import { DefectsAccordion } from './DefectsAccordion';
import { ComboSelect } from '@/components/shared/ComboSelect';

// Alias kept for every existing caller/import site — the canonical shape
// now lives as SensoryEvaluationValues (lib/types/coffee.ts) so it can be
// reused outside this component too (see components/kitchen/
// CustomCoffeeCuppingForm.tsx, the isolated "Мой кофе" cupping flow).
// The two optional grinder fields are workflow metadata for the grind
// converter (PRODUCT_BACKLOG #2, phase 2): the user's own grinder, captured
// only when the caller passes a source recipe to convert from. The store
// strips them before persisting — a TastingRecord never carries them.
export type TastingFormValues = SensoryEvaluationValues & {
  grinderModel?: string | null;
  grinderSetting?: string | null;
};

// The adapt-source recipe's grinder (e.g. a roaster benchmark written for an
// EK43) — when present, the form asks which grinder/setting the user
// actually brewed on, and the save path logs that pair as a grind-conversion
// confirmation for the community table.
export interface GrindSourceRecipe {
  grinderModel: string;
  grinderSetting: string;
}

const fieldClasses =
  'w-full rounded-md border border-powder-line bg-surface px-4 py-3 text-sm ' +
  'text-bordeaux placeholder:text-bordeaux-mute focus:border-bordeaux';

// The reusable sensory evaluation engine behind BOTH the catalog-linked
// blind-cupping flow (/passport/[lotId]/taste) and the fully isolated
// "Мой кофе" cupping in Coffee Kitchen — this component itself never reads
// or writes a lotId/coffeeShopId/etc, so it has nothing catalog-specific to
// strip out for the isolated mode; a caller just wraps its own
// metadata/brewing-params fields around it. onCancel is optional so the
// original single-button /taste flow stays unchanged.
export function TastingForm({
  onSave,
  onCancel,
  submitLabel = 'Сохранить дегустацию в дневник',
  drinkCategory,
  initialValues,
  sourceRecipe,
}: {
  onSave: (values: TastingFormValues) => void;
  onCancel?: () => void;
  submitLabel?: string;
  // Adapts Уровень 3 with category-specific extra axes, layered on top of
  // the fixed acidity/sweetness/body/bitterness profile below (never
  // replacing it — see SensoryEvaluationValues). Omitted by the isolated
  // "Мой кофе" cupping flow (CustomCoffeeCuppingForm), which has no drink
  // selection step and renders the original, category-agnostic form.
  drinkCategory?: DrinkCategory;
  initialValues?: TastingFormValues;
  // When given, the form shows the optional "Ваш помол" section — asking for
  // the user's grinder only makes sense against a source recipe's grinder.
  sourceRecipe?: GrindSourceRecipe | null;
}) {
  // The parent retains the draft while the barista step is open. Remounting
  // after "Назад" restores it, while a new tasting keeps the original defaults.
  const [rating, setRating] = useState(initialValues?.rating ?? 0);
  const [acidity, setAcidity] = useState(initialValues?.guestFlavorProfile.acidity ?? 3);
  const [sweetness, setSweetness] = useState(initialValues?.guestFlavorProfile.sweetness ?? 3);
  const [body, setBody] = useState(initialValues?.guestFlavorProfile.body ?? 3);
  const [bitterness, setBitterness] = useState(initialValues?.guestFlavorProfile.bitterness ?? 3);
  const [bodyTexture, setBodyTexture] = useState<BodyTexture | null>(initialValues?.bodyTexture ?? null);
  const [sensoryTags, setSensoryTags] = useState<SensoryTagId[]>(initialValues?.sensoryTags ?? []);
  const [subDescriptors, setSubDescriptors] = useState<FlavorSubDescriptors>(initialValues?.subDescriptors ?? {});
  const [defects, setDefects] = useState<DefectId[]>(initialValues?.defects ?? []);
  const [liked, setLiked] = useState(initialValues?.liked ?? '');
  const [disliked, setDisliked] = useState(initialValues?.disliked ?? '');
  const [note, setNote] = useState(initialValues?.note ?? '');
  const [milkBalance, setMilkBalance] = useState(initialValues?.milkBalance ?? 3);
  const [coffeeReadability, setCoffeeReadability] = useState(initialValues?.coffeeReadability ?? 3);
  const [creaminess, setCreaminess] = useState(initialValues?.creaminess ?? 3);
  const [aftertaste, setAftertaste] = useState(initialValues?.aftertaste ?? 3);
  const [grinderModel, setGrinderModel] = useState(initialValues?.grinderModel ?? '');
  const [grinderSetting, setGrinderSetting] = useState(initialValues?.grinderSetting ?? '');

  const showMilkAxes = drinkCategory === 'milk_based';
  const showAftertasteAxis = drinkCategory === 'black_coffee' || drinkCategory === 'filter_alternative';

  const canSave = rating > 0;

  return (
    <div className="flex flex-col gap-8">
      <div>
        <p className="section-label mb-4">Оценка</p>
        <RatingInput value={rating} onChange={setRating} />
      </div>

      <div>
        <p className="section-label mb-4">Ваш вкусовой профиль</p>
        <div className="flex flex-col gap-5">
          <FlavorSlider label="Кислотность" value={acidity} onChange={setAcidity} />
          <FlavorSlider label="Сладость" value={sweetness} onChange={setSweetness} />
          <FlavorSlider label="Плотность" value={body} onChange={setBody} />
          <FlavorSlider label="Горечь" value={bitterness} onChange={setBitterness} />
        </div>
      </div>

      {showMilkAxes && (
        <div>
          <p className="section-label mb-4">Баланс и текстура</p>
          <div className="flex flex-col gap-5">
            <FlavorSlider label="Баланс кофе и молока" value={milkBalance} onChange={setMilkBalance} />
            <FlavorSlider label="Читаемость кофе через молоко" value={coffeeReadability} onChange={setCoffeeReadability} />
            <FlavorSlider label="Сливочность" value={creaminess} onChange={setCreaminess} />
          </div>
        </div>
      )}

      {showAftertasteAxis && (
        <div>
          <p className="section-label mb-4">Послевкусие</p>
          <FlavorSlider label="Длительность и чистота послевкусия" value={aftertaste} onChange={setAftertaste} />
        </div>
      )}

      <div>
        <p className="section-label mb-4">Текстура тела</p>
        <BodyTextureSelector value={bodyTexture} onChange={setBodyTexture} />
      </div>

      <div>
        <p className="section-label mb-1">Вкусовые впечатления</p>
        <p className="text-xs text-bordeaux-dim mb-4">
          Опишите так, как чувствуете вы — здесь нет правильного ответа.
        </p>
        <SensoryTagPicker
          sensoryTags={sensoryTags}
          onSensoryTagsChange={setSensoryTags}
          subDescriptors={subDescriptors}
          onSubDescriptorsChange={setSubDescriptors}
        />
      </div>

      <DefectsAccordion selected={defects} onChange={setDefects} />

      <div>
        <label htmlFor="liked" className="section-label mb-4 block">
          Что вам понравилось?
        </label>
        <textarea
          id="liked"
          rows={2}
          value={liked}
          onChange={(event) => setLiked(event.target.value)}
          placeholder="Яркая кислотность, ароматное послевкусие…"
          className={fieldClasses}
        />
      </div>

      <div>
        <label htmlFor="disliked" className="section-label mb-4 block">
          Что не понравилось?
        </label>
        <textarea
          id="disliked"
          rows={2}
          value={disliked}
          onChange={(event) => setDisliked(event.target.value)}
          placeholder="Слишком терпко, не хватило сладости…"
          className={fieldClasses}
        />
      </div>

      <div>
        <label htmlFor="note" className="section-label mb-4 block">
          Заметки (необязательно)
        </label>
        <textarea
          id="note"
          rows={2}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Свободные впечатления о чашке"
          className={fieldClasses}
        />
      </div>

      {sourceRecipe && (
        <div>
          <p className="section-label mb-1">Ваш помол</p>
          <p className="text-xs text-bordeaux-dim mb-4">
            Рецепт «{sourceRecipe.grinderModel} · {sourceRecipe.grinderSetting}» — укажите, на чём мололи вы.
            Пара «источник → ваша кофемолка» помогает другим переводить настройки помола (необязательно).
          </p>
          <div className="flex flex-col gap-3">
            <ComboSelect label="Кофемолка" options={HOME_GRINDER_MODELS} value={grinderModel} onChange={setGrinderModel} />
            <div>
              <label htmlFor="grinder-setting" className="block text-xs text-bordeaux-dim mb-1.5">
                Настройка помола
              </label>
              <input
                id="grinder-setting"
                value={grinderSetting}
                onChange={(event) => setGrinderSetting(event.target.value)}
                placeholder="Клик 24 / деление 20"
                className={fieldClasses}
              />
            </div>
          </div>
        </div>
      )}

      <div className="flex gap-3">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center rounded-md border border-powder-line
                       text-bordeaux font-body font-medium text-sm px-6 py-4 flex-1
                       hover:bg-powder-deep transition-colors"
          >
            Отмена
          </button>
        )}
        <button
          type="button"
          disabled={!canSave}
          onClick={() =>
            onSave({
              rating,
              guestFlavorProfile: { acidity, sweetness, body, bitterness },
              bodyTexture,
              sensoryTags,
              subDescriptors,
              defects,
              liked,
              disliked,
              note,
              milkBalance: showMilkAxes ? milkBalance : null,
              coffeeReadability: showMilkAxes ? coffeeReadability : null,
              creaminess: showMilkAxes ? creaminess : null,
              aftertaste: showAftertasteAxis ? aftertaste : null,
              grinderModel: sourceRecipe ? grinderModel.trim() || null : null,
              grinderSetting: sourceRecipe ? grinderSetting.trim() || null : null,
            })
          }
          className={`inline-flex items-center justify-center rounded-md bg-bordeaux
                     text-surface font-body font-medium text-sm px-6 py-4
                     hover:bg-bordeaux-deep transition-colors
                     disabled:opacity-40 disabled:pointer-events-none ${onCancel ? 'flex-[2]' : 'w-full'}`}
        >
          {submitLabel}
        </button>
      </div>
      {!canSave && (
        <p className="text-xs text-bordeaux-dim -mt-4 text-center">Поставьте оценку, чтобы сохранить</p>
      )}
    </div>
  );
}
