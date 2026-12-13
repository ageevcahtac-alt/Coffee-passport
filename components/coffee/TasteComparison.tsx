'use client';

import { useEffect, useMemo, useState } from 'react';
import { FLAVOR_AXES, type Lot, type RoasterFlavorProfile, type TastingRecord } from '@/lib/types/coffee';
import { getReferenceTasteProfileById } from '@/lib/data/canonicalLotStore';
import { compareDescriptors, getGuestDescriptorWords } from '@/lib/journey/tasteDescriptors';
import { StarRating } from './StarRating';
import { FlavorRadar } from './FlavorRadar';
import { PossibleInfluences } from './PossibleInfluences';
import { DescriptorTags } from './DescriptorTags';

// docs/reports/TASTE_INTENT_HISTORICAL_LINK_IMPLEMENTATION.md — mirrors the Public
// Passport's own roast-intent pattern (app/(site)/passport/[lotId]/page.tsx):
// prefer the EXACT version this tasting was recorded against, over
// "whatever is active now." Pulled out as its own function (rather than
// inlined in the effect below) so the version-selection rule itself — not
// React's effect plumbing — is what gets unit tested. A tasting with no
// linked reference yet (recorded before this shipped, or claimed before its
// own async lookup resolved), or whose linked version fails to resolve,
// falls through to `fallback` (the lot's current active profile) exactly as
// every tasting behaved before this existed.
export async function resolveComparisonRoasterProfile(
  tasting: Pick<TastingRecord, 'referenceTasteProfileId'>,
  fallback: RoasterFlavorProfile,
  fetchById: (id: string) => Promise<RoasterFlavorProfile | null> = getReferenceTasteProfileById
): Promise<RoasterFlavorProfile> {
  const linkedId = tasting.referenceTasteProfileId ?? null;
  if (!linkedId) return fallback;
  const profile = await fetchById(linkedId);
  return profile ?? fallback;
}

// Contextual Taste (docs/reports/COFFEE_PASSPORT_CONTEXTUAL_TASTE_UX.md) — this
// component used to open with a scored diff table (+N/-N, "совпадение")
// comparing only four abstract numeric axes, with the guest's own rating
// sat directly beside the roaster's Q-Score as if the two were the same
// kind of number. Neither guest descriptor words nor the roaster's
// declared descriptor list were ever shown here at all. Restructured
// around the actual words each side used — see §7 of that document for
// why "shared/different" beats a scored table on UX clarity, not looks.
export function TasteComparison({
  lot,
  tasting,
  animate = false,
}: {
  lot: Lot;
  tasting: TastingRecord;
  animate?: boolean;
}) {
  const [roasterProfile, setRoasterProfile] = useState<RoasterFlavorProfile>(lot.roasterFlavorProfile);
  const [detailsExpanded, setDetailsExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    resolveComparisonRoasterProfile(tasting, lot.roasterFlavorProfile).then((profile) => {
      if (!cancelled) setRoasterProfile(profile);
    });
    return () => {
      cancelled = true;
    };
  }, [tasting.referenceTasteProfileId, lot.roasterFlavorProfile]);

  const guestValues = FLAVOR_AXES.map(({ key }) => tasting.guestFlavorProfile[key]);
  const roasterValues = FLAVOR_AXES.map(({ key }) => roasterProfile[key]);

  // Lot.descriptors is a live, roaster-editable field (no version history,
  // unlike reference_taste_profiles) — see the module comment above and
  // docs/reports/COFFEE_PASSPORT_CONTEXTUAL_TASTE_UX.md's disclosed limitation: this is
  // always "the profile as currently declared," not a frozen historical
  // snapshot of what it said the day this tasting was recorded.
  const comparison = useMemo(
    () => compareDescriptors(getGuestDescriptorWords(tasting.sensoryTags, tasting.subDescriptors), lot.descriptors),
    [tasting.sensoryTags, tasting.subDescriptors, lot.descriptors]
  );
  const hasDifference = comparison.guestOnly.length > 0 || comparison.referenceOnly.length > 0;
  const hasAnyDescriptors = comparison.guestDescriptors.length > 0 || comparison.referenceDescriptors.length > 0;

  return (
    <div
      className={`rounded-md border border-powder-line bg-surface p-5 ${animate ? 'reveal-fade' : ''}`}
    >
      <p className="section-label mb-1">Ваше восприятие и профиль лота</p>
      <p className="text-xs text-ink-dim mb-5">Это не экзамен на правильный вкус.</p>

      <div className="mb-5">
        <p className="text-xs text-ink-dim mb-1.5">Насколько понравилась чашка?</p>
        <StarRating value={tasting.rating} label={`Ваша оценка ${tasting.rating} из 5`} />
      </div>

      {/* Live-cupping finding (feat/cupping-journey-fixes): the radar is the
          whole point of the «Сравнить» tab — owner decision: "паутину
          возвращаем, не прячем". Shown immediately, before any descriptor
          words, not behind the «Подробнее о восприятии» toggle. Only the
          numeric per-axis table stays in that toggle below. Series data is
          untouched (same guestValues/roasterValues, same resolver). */}
      <div className="mb-5">
        <p className="text-xs text-ink-dim mb-2">Паутина вкуса</p>
        <FlavorRadar
          series={[
            { label: 'Вы', color: 'var(--color-turquoise-deep)', values: guestValues },
            { label: 'Обжарщик', color: 'var(--color-coral-cta)', values: roasterValues },
          ]}
        />
        <div className="flex items-center justify-center gap-4 mt-2 text-xs text-ink-dim">
          <span className="flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: 'var(--color-turquoise-deep)' }}
            />
            Вы
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-coral-cta shrink-0" />
            Обжарщик
          </span>
        </div>
      </div>

      {hasAnyDescriptors ? (
        <div className="mb-2">
          {/* My perception comes first and reads more prominently than the
              lot's declared profile below it — the guest's own read is the
              headline, not a column beside the "official" one. */}
          <div className="mb-5">
            <p className="text-sm font-medium text-ink mb-2">Вы почувствовали</p>
            {comparison.guestDescriptors.length > 0 ? (
              <DescriptorTags descriptors={comparison.guestDescriptors} />
            ) : (
              <p className="text-sm text-ink-dim">—</p>
            )}
          </div>

          <div className="mb-5">
            <p className="text-xs text-ink-dim mb-2">Профиль лота (текущий)</p>
            {comparison.referenceDescriptors.length > 0 ? (
              <DescriptorTags descriptors={comparison.referenceDescriptors} />
            ) : (
              <p className="text-sm text-ink-dim">—</p>
            )}
          </div>

          {comparison.referenceDescriptors.length === 0 ? (
            <p className="text-xs text-ink-dim">
              Обжарщик пока не указал дескрипторы вкуса для этого лота — сравнивать пока не с чем,
              но ваше собственное впечатление уже сохранено.
            </p>
          ) : (
            <>
              {comparison.shared.length > 0 && (
                <div className="mb-3">
                  <p className="text-xs text-ink-dim mb-2">Совпало</p>
                  <DescriptorTags descriptors={comparison.shared} />
                </div>
              )}

              {hasDifference && (
                <div className="mb-3">
                  <p className="text-xs text-ink-dim mb-2">По-разному</p>
                  <div className="flex flex-col gap-3">
                    {comparison.guestOnly.length > 0 && (
                      <div>
                        <p className="text-[11px] text-ink-dim mb-1">У вас</p>
                        <DescriptorTags descriptors={comparison.guestOnly} />
                      </div>
                    )}
                    {comparison.referenceOnly.length > 0 && (
                      <div>
                        <p className="text-[11px] text-ink-dim mb-1">В профиле лота</p>
                        <DescriptorTags descriptors={comparison.referenceOnly} />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {!hasDifference && comparison.shared.length > 0 && (
                <p className="text-xs text-ink-dim">
                  Ваше восприятие совпало с профилем лота — это тоже одна из историй, не «правильный
                  ответ».
                </p>
              )}

              {comparison.shared.length === 0 && hasDifference && (
                <p className="text-xs text-ink-dim">
                  Слова разошлись полностью — и это нормально: даже один и тот же кофе раскрывается
                  по-разному.
                </p>
              )}

              {hasDifference && <PossibleInfluences />}
            </>
          )}
        </div>
      ) : (
        <p className="text-xs text-ink-dim mb-2">
          Вы сосредоточились на числовых ощущениях, а не на конкретных дескрипторах — это тоже
          валидный способ пробовать.
        </p>
      )}

      <div className="mt-5 border-t border-powder-line pt-4">
        <button
          type="button"
          onClick={() => setDetailsExpanded((value) => !value)}
          aria-expanded={detailsExpanded}
          className="flex w-full items-center justify-between text-left text-xs text-ink-dim hover:text-ink transition-colors"
        >
          <span>Подробнее о восприятии</span>
          <span aria-hidden="true" className="text-ink-mute">
            {detailsExpanded ? '−' : '+'}
          </span>
        </button>

        {detailsExpanded && (
          <div className="mt-4">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="text-ink-dim">
                    <th className="text-left font-normal pb-2">Ось восприятия</th>
                    <th className="text-right font-normal pb-2">Эталон обжарщика</th>
                    <th className="text-right font-normal pb-2">Ваша оценка</th>
                    <th className="text-right font-normal pb-2">Разница</th>
                  </tr>
                </thead>
                <tbody>
                  {FLAVOR_AXES.map(({ key, label }, i) => {
                    const diff = guestValues[i] - roasterValues[i];
                    return (
                      <tr key={key} className="border-t border-powder-line">
                        <td className="py-2 text-ink">{label}</td>
                        <td className="py-2 text-right data-value text-ink">{roasterValues[i]}/5</td>
                        <td className="py-2 text-right data-value text-ink">{guestValues[i]}/5</td>
                        <td
                          className={`py-2 text-right data-value ${
                            diff === 0 ? 'text-ink-dim' : diff > 0 ? 'text-ink font-medium' : 'text-ink-dim'
                          }`}
                        >
                          {diff === 0 ? 'совпадение' : diff > 0 ? `+${diff}` : diff}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
