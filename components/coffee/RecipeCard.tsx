'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { BrewingRecipe } from '@/lib/types/coffee';
import { computeExtraction } from '@/lib/utils/extraction';
import { formatTastingDate } from '@/lib/utils/date';
import { ExtractionChart, type ExtractionPoint } from '@/components/coffee/ExtractionChart';
import { VoteButtons } from '@/components/coffee/VoteButtons';
import { markPendingGrindSource } from '@/lib/journey/pendingGrindSourceFlag';

export function RecipeCard({
  recipe,
  currentUserId,
  onAdapt,
  isCommunityTop = false,
  titleOverride,
  isOwnBarista = false,
  onEdit,
  onPublish,
  onDelete,
  publishing = false,
  deleting = false,
  publishBlockedUntil = null,
}: {
  recipe: BrewingRecipe;
  currentUserId: string;
  onAdapt?: (recipe: BrewingRecipe) => void;
  // Computed by the caller (see ExtractionTab.tsx) from live vote counts —
  // never a stored flag. There is deliberately no manual "assign this"
  // action anywhere; the algorithm is the only source of this badge.
  isCommunityTop?: boolean;
  // Used by RoasterCafeRecommendations to relabel the card "Рекомендация
  // обжарщика" / "Рекомендация кофейни" in that always-both-visible
  // comparison layout, instead of the granular authorship badge below
  // (still the right label everywhere this override isn't passed — a
  // per-tab list in ExtractionTab, say, where several roaster/shop
  // recipes can appear side by side and need to stay distinguishable).
  titleOverride?: string;
  // barista recipes can't be identified as "own" via authorType/authorId
  // === currentUserId the way an enthusiast recipe can (currentUserId is a
  // guest account id, never a barista id) — the caller (barista dashboard)
  // already knows it's rendering that barista's own recipe, so it just
  // says so directly.
  isOwnBarista?: boolean;
  // Edit/Publish/Delete are only ever wired up by callers showing a
  // barista's or enthusiast's OWN recipes (LotRecipeRow, ExtractionTab's
  // "Мои рецепты" tab, MyRecipesShelf) — omitted entirely elsewhere (e.g.
  // browsing someone else's published recipe), so the buttons simply don't
  // render there.
  onEdit?: (recipe: BrewingRecipe) => void;
  onPublish?: (recipe: BrewingRecipe) => void;
  onDelete?: (recipe: BrewingRecipe) => void;
  publishing?: boolean;
  deleting?: boolean;
  // Next eligible publish date for this recipe's (author, method) pair —
  // null means publishing is allowed right now. See
  // lib/utils/recipeLimits.ts's getNextPublishEligibleAt.
  publishBlockedUntil?: Date | null;
}) {
  const isOwn = (recipe.authorType === 'enthusiast' && recipe.authorId === currentUserId) || isOwnBarista;
  const ratio = recipe.doseG > 0 ? recipe.yieldG / recipe.doseG : null;
  const isEspresso = recipe.brewingMethodId === 'espresso';
  const badge = titleOverride ? { text: titleOverride, className: getAuthorBadge(recipe, isOwn).className } : getAuthorBadge(recipe, isOwn);
  // Every published recipe is votable — roaster/coffee_shop recipes are
  // always isPublic (see ProRecipeForm); barista and enthusiast recipes
  // only once explicitly published (see RECIPE_LIMITS' publish cooldown).
  // Powers /top-recipes' three categories.
  const isVotable = recipe.isPublic;

  const [showExtraction, setShowExtraction] = useState(false);
  const [myTds, setMyTds] = useState('');
  const router = useRouter();

  // "Сварил по этому рецепту" (Grind Converter phase 3): carry this recipe's
  // grinder into the blind-taste flow so the tasting form can ask which
  // grinder/setting the user actually brewed on — the save path logs that
  // pair as a grind-conversion confirmation (and, with community consent,
  // syncs it, see lib/journey/store.ts). Needs the full grinder pair and a
  // lot to navigate to; without them there is no conversion to confirm.
  const canStartBrewTasting = Boolean(recipe.grinderModel && recipe.grinderSetting && recipe.lotId);
  function startBrewTasting() {
    if (!recipe.grinderModel || !recipe.grinderSetting || !recipe.lotId) return;
    markPendingGrindSource(recipe.lotId, {
      grinderModel: recipe.grinderModel,
      grinderSetting: recipe.grinderSetting,
    });
    router.push(`/passport/${encodeURIComponent(recipe.lotId)}/taste`);
  }

  const authorResult = recipe.measuredTdsPercent
    ? computeExtraction({ doseG: recipe.doseG, yieldG: recipe.yieldG, tdsPercent: recipe.measuredTdsPercent })
    : null;
  const myTdsValue = Number(myTds);
  const myResult =
    myTds.trim() && Number.isFinite(myTdsValue) && myTdsValue > 0
      ? computeExtraction({ doseG: recipe.doseG, yieldG: recipe.yieldG, tdsPercent: myTdsValue })
      : null;

  const extractionPoints: ExtractionPoint[] = [
    ...(authorResult
      ? [{ label: `${recipe.authorName}, ${recipe.measuredTdsPercent}%`, ...authorResult, color: '#C94837' }]
      : []),
    ...(myResult ? [{ label: `Моя чашка, ${myTdsValue}%`, ...myResult, color: '#27706A' }] : []),
  ];

  return (
    <div
      className={`rounded-md border bg-surface p-5 ${
        isCommunityTop ? 'border-coral ring-1 ring-bordeaux/40' : 'border-powder-line'
      }`}
    >
      <div className="flex items-start justify-between gap-4 mb-3">
        <div className="min-w-0">
          {isCommunityTop && (
            <span className="inline-block mb-1.5 rounded-full bg-coral-light text-bordeaux text-[10px] font-medium uppercase tracking-widest2 px-2 py-0.5">
              🔥 Топ сообщества
            </span>
          )}
          <p className="text-xs uppercase tracking-widest2 text-bordeaux-dim truncate">{recipe.authorName}</p>
          <span
            className={`inline-block mt-1 rounded-full border text-[10px] uppercase tracking-widest2 px-2 py-0.5 ${badge.className}`}
          >
            {badge.text}
          </span>
          {isOwn && !recipe.isPublic && (onPublish || onDelete) && (
            <span className="inline-block mt-1 ml-1.5 rounded-full border border-bordeaux-mute text-bordeaux-dim text-[10px] uppercase tracking-widest2 px-2 py-0.5">
              Черновик
            </span>
          )}
          {isOwn && (recipe.grinderModel || recipe.equipmentModel) && (
            <p className="text-[11px] text-bordeaux-dim mt-1.5 break-words">
              {[recipe.grinderModel, recipe.equipmentModel].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        {ratio !== null && (
          <span className="data-value text-sm text-bordeaux shrink-0">1:{ratio.toFixed(1)}</span>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm mb-4">
        <Row label="Доза" value={`${recipe.doseG} г`} />
        <Row label="Выход" value={`${recipe.yieldG} г`} />
        {recipe.grinderModel && <Row label="Кофемолка" value={recipe.grinderModel} full />}
        {recipe.grinderSetting && <Row label="Помол" value={recipe.grinderSetting} full />}
        {recipe.waterTempC > 0 && <Row label="Вода" value={`${recipe.waterTempC}°C`} />}
        {(recipe.waterBrand || recipe.waterTds || recipe.waterCustomMineralization) && (
          <Row
            label="Минерализация"
            full
            value={[recipe.waterBrand, recipe.waterTds ? `${recipe.waterTds} ppm` : '', recipe.waterCustomMineralization]
              .filter(Boolean)
              .join(' · ')}
          />
        )}
        {recipe.bloomTimeSec !== null && <Row label="Блум" value={`${recipe.bloomTimeSec} сек`} />}
        {recipe.preInfusionSec !== null && <Row label="Пре-инфузия" value={`${recipe.preInfusionSec} сек`} />}
        {recipe.flowRateGPerSec !== null && <Row label="Поток" value={`${recipe.flowRateGPerSec} г/сек`} />}
        {recipe.totalTimeSec > 0 && <Row label="Общее время" value={`${recipe.totalTimeSec} сек`} />}
        {recipe.equipmentModel && <Row label="Оборудование" value={recipe.equipmentModel} full />}
        {isEspresso && recipe.pressureBar !== null && <Row label="Давление" value={`${recipe.pressureBar} bar`} />}
        {isEspresso && recipe.pressureProfile && <Row label="Профиль давления" value={recipe.pressureProfile} full />}
        {recipe.measuredTdsPercent !== null && <Row label="TDS чашки" value={`${recipe.measuredTdsPercent}%`} />}
      </dl>

      {recipe.notes && <p className="text-sm text-bordeaux leading-relaxed mb-4">{recipe.notes}</p>}

      <div className="border-t border-powder-line pt-4 mb-4">
        <button
          type="button"
          onClick={() => setShowExtraction((prev) => !prev)}
          className="text-sm text-bordeaux underline underline-offset-2 hover:text-bordeaux"
        >
          {showExtraction ? 'Скрыть график экстракции' : 'Проверить экстракцию'}
        </button>

        {showExtraction && (
          <div className="mt-4">
            <p className="text-xs text-bordeaux-dim mb-3 leading-relaxed">
              По горизонтали — экстракция (EY%): какая доля кофе перешла из таблетки в чашку. По вертикали —
              крепость (TDS%): насколько концентрирован напиток. Пунктирная зона — ориентировочный диапазон
              «золотой чашки»: попадание в неё — хороший знак, но не гарантия вкуса. Точка левее зоны — скорее
              недоэкстракция (может быть кисло и пусто), правее — скорее переэкстракция (может быть горько и
              вяжуще) — судите прежде всего по чашке.
            </p>
            {extractionPoints.length === 0 && (
              <p className="text-xs text-bordeaux-dim mb-3">
                Введите TDS вашей чашки (рефрактометр), чтобы увидеть, куда попадает экстракция.
              </p>
            )}
            <ExtractionChart brewingMethodId={recipe.brewingMethodId} points={extractionPoints} />
            <div className="flex items-center gap-2 mt-3">
              <label htmlFor={`my-tds-${recipe.id}`} className="text-xs text-bordeaux-dim shrink-0">
                Мой TDS, %
              </label>
              <input
                id={`my-tds-${recipe.id}`}
                type="number"
                step="0.01"
                min="0"
                value={myTds}
                onChange={(e) => setMyTds(e.target.value)}
                placeholder="1.32"
                className="w-24 rounded-md border border-powder-line bg-surface px-2 py-1.5 text-xs data-value text-bordeaux focus:border-bordeaux"
              />
              {myResult && <span className="text-xs text-bordeaux-dim">EY {myResult.extractionYieldPercent}%</span>}
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {canStartBrewTasting && (
            <button
              type="button"
              onClick={startBrewTasting}
              className="text-sm text-bordeaux underline underline-offset-2 hover:text-bordeaux"
            >
              Сварил по этому рецепту
            </button>
          )}
          {!isOwn && onAdapt && (
            <button
              type="button"
              onClick={() => onAdapt(recipe)}
              className="text-sm text-bordeaux underline underline-offset-2 hover:text-bordeaux"
            >
              Адаптировать под себя
            </button>
          )}
        </div>
        {isVotable && <VoteButtons recipeId={recipe.id} currentUserId={currentUserId} />}
      </div>

      {isOwn && (onEdit || onPublish || onDelete) && (
        <div className="border-t border-powder-line mt-4 pt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          {onEdit && (
            <button
              type="button"
              onClick={() => onEdit(recipe)}
              className="text-sm text-bordeaux underline underline-offset-2 hover:text-bordeaux"
            >
              Редактировать
            </button>
          )}
          {onPublish && !recipe.isPublic && (
            <button
              type="button"
              onClick={() => onPublish(recipe)}
              disabled={publishing || Boolean(publishBlockedUntil)}
              className="text-sm text-bordeaux underline underline-offset-2 hover:text-bordeaux disabled:opacity-40 disabled:pointer-events-none disabled:no-underline"
            >
              {publishing ? 'Публикация…' : 'Опубликовать'}
            </button>
          )}
          {onPublish && !recipe.isPublic && publishBlockedUntil && (
            <span className="text-xs text-bordeaux-dim">
              Доступно с {formatTastingDate(publishBlockedUntil.toISOString())}
            </span>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(recipe)}
              disabled={deleting}
              className="text-sm text-turquoise-deep underline underline-offset-2 hover:text-bordeaux disabled:opacity-40"
            >
              {deleting ? 'Удаление…' : 'Удалить'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// Who authored this recipe determines both the label and the accent color
// — gold is reserved for "official" (roaster) content per DESIGN.md, moss
// marks a coffee shop's own adaptation, and rating (not gold) marks the
// viewer's own recipe so it never reads as if it were an official pick.
function getAuthorBadge(recipe: BrewingRecipe, isOwn: boolean): { text: string; className: string } {
  if (recipe.authorType === 'roaster') {
    return {
      text: recipe.isBenchmark ? `Официальный бенчмарк · ${recipe.authorName}` : `Рецепт обжарщика · ${recipe.authorName}`,
      className: 'border-coral text-bordeaux',
    };
  }
  if (recipe.authorType === 'coffee_shop') {
    return { text: `Рецепт кофейни · ${recipe.authorName}`, className: 'border-pistachio text-pistachio-deep' };
  }
  if (recipe.authorType === 'barista') {
    return { text: `Рекомендация бариста · ${recipe.authorName}`, className: 'border-bordeaux-dim text-bordeaux' };
  }
  if (isOwn) {
    return { text: 'Ваш рецепт', className: 'border-turquoise-deep text-turquoise-deep' };
  }
  return { text: `Рецепт сообщества · ${recipe.authorName}`, className: 'border-powder-line text-bordeaux-dim' };
}

// `full` spans both grid columns — needed for any value that can run long
// (grinder/equipment model names, the combined water-mineralization
// string) so it wraps onto its own line instead of colliding with its
// label in a cramped half-width mobile column. Short numeric fields keep
// the compact two-up label/value row.
function Row({ label, value, full = false }: { label: string; value: string; full?: boolean }) {
  if (!value) return null;
  if (full) {
    return (
      <div className="col-span-2 min-w-0">
        <dt className="text-bordeaux-dim text-xs mb-0.5">{label}</dt>
        <dd className="data-value text-bordeaux break-words">{value}</dd>
      </div>
    );
  }
  return (
    <div className="flex items-baseline justify-between gap-2 min-w-0">
      <dt className="text-bordeaux-dim shrink-0">{label}</dt>
      <dd className="data-value text-bordeaux text-right truncate">{value}</dd>
    </div>
  );
}
