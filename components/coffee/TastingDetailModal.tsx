'use client';

import { useEffect } from 'react';
import type { TastingRecord } from '@/lib/types/coffee';
import { getMergedLotById } from '@/lib/data/lotsStore';
import { getRoasterById } from '@/lib/data/roasters';
import { UNSPECIFIED_BARISTA_ID } from '@/lib/data/baristas';
import { ProducerRoasterCard } from './ProducerRoasterCard';
import { RoasterCafeRecommendations } from './RoasterCafeRecommendations';
import { TastingRecordDetails } from './TastingRecordDetails';

export function TastingDetailModal({
  record,
  onClose,
}: {
  record: TastingRecord;
  onClose: () => void;
}) {
  // This modal only ever opens on the current user's own tasting record —
  // reached from /journey or the CoffeeJourney feed, both already scoped to
  // the signed-in/anonymous-device user — so the record's own userId IS the
  // current user, no separate prop needed.
  const currentUserId = record.userId;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const lot = getMergedLotById(record.lotId);
  const roaster = getRoasterById(record.roasterId);

  // П.3 живого прогона: the record itself is always renderable — it never
  // depends on lot metadata. Only the lot/roaster add-on sections are
  // gated, so a tasting stays readable even while the catalog sync is
  // catching up (the modal used to vanish entirely on a missing lot).
  const lotName = lot?.name ?? record.lotId;
  const roasterName = roaster?.name ?? record.roasterId;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/40"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${lotName} — детали дегустации`}
        onClick={(event) => event.stopPropagation()}
        className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-md sm:rounded-md
                   bg-surface p-6"
      >
        <div className="flex items-start justify-between gap-4 mb-6">
          <div>
            <h2 className="font-display text-2xl text-ink leading-tight">{lotName}</h2>
            <p className="text-xs uppercase tracking-widest2 text-ink-dim mt-1">{roasterName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="text-ink-dim text-2xl leading-none px-1 shrink-0"
          >
            ×
          </button>
        </div>

        <TastingRecordDetails record={record} />

        {lot && roaster && (
          <>
            <div className="mt-6">
              <p className="section-label mb-3">Рецепт для этого способа</p>
              <RoasterCafeRecommendations
                lot={lot}
                roaster={roaster}
                shopId={record.coffeeShopId}
                baristaId={record.baristaId !== UNSPECIFIED_BARISTA_ID ? record.baristaId : null}
                brewingMethodId={record.brewingMethod}
                currentUserId={currentUserId}
                currentUserName="Вы"
              />
            </div>

            <div className="mt-6">
              <p className="section-label mb-3">Происхождение и обжарка</p>
              <ProducerRoasterCard lot={lot} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
