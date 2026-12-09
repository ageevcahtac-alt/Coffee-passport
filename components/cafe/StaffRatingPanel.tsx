'use client';

import { useShopCheckins } from '@/lib/data/useShopCheckins';
import { getMergedLotById } from '@/lib/data/lotsStore';
import { formatDate } from '@/lib/utils/date';
import { StarRating } from '@/components/coffee/StarRating';
import { useStaffSession } from '@/lib/auth/staffSession';
import type { TastingRecord } from '@/lib/types/coffee';

function pluralizeVotes(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'оценка';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'оценки';
  return 'оценок';
}

// Guest ratings for a staff member come straight out of the same
// TastingRecord data the "coffee vs staff" split on the dashboard home uses
// (see components/cafe/GuestFeedback.tsx) — just filtered down to one
// baristaId instead of one shop, since a card here is scoped to one person.
// Reads via useShopCheckins (this cabinet's own cafeId, from
// useStaffSession) rather than useJourney() — see
// lib/data/cafeShopCheckins.ts for why: useJourney() only ever holds the
// signed-in account's own checkins, not the whole shop's.
export function StaffRatingPanel({ staffId }: { staffId: string }) {
  const { cafeId } = useStaffSession();
  const { records, loading } = useShopCheckins(cafeId ?? '');
  const rated = [...records]
    .filter((record) => record.baristaId === staffId && record.baristaRating > 0)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const total = rated.length;
  const average = total > 0 ? rated.reduce((sum, r) => sum + r.baristaRating, 0) / total : 0;
  const distribution = [5, 4, 3, 2, 1].map((star) => ({
    star,
    count: rated.filter((record) => record.baristaRating === star).length,
  }));

  return (
    <>
      <p className="section-label mb-4">Оценки гостей</p>
      {loading ? (
        <p className="text-bordeaux-dim text-sm mb-10">Загрузка оценок…</p>
      ) : total === 0 ? (
        <p className="text-bordeaux-dim text-sm mb-10">Пока нет оценок от гостей.</p>
      ) : (
        <div className="mb-10">
          <div className="flex items-baseline gap-4 mb-5">
            <span className="font-display text-4xl text-bordeaux">{average.toFixed(1)}</span>
            <div>
              <StarRating
                value={Math.round(average)}
                label={`Средняя оценка ${average.toFixed(1)} из 5`}
              />
              <p className="text-xs text-bordeaux-dim mt-1">
                {total} {pluralizeVotes(total)}
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            {distribution.map(({ star, count }) => (
              <div key={star} className="flex items-center gap-3">
                <span className="data-value text-xs text-bordeaux-dim w-8 shrink-0">{star} ★</span>
                <div className="flex-1 h-2 rounded-full bg-powder-deep overflow-hidden">
                  <div
                    className="h-full bg-coral-light"
                    style={{ width: total > 0 ? `${(count / total) * 100}%` : '0%' }}
                  />
                </div>
                <span className="data-value text-xs text-bordeaux-dim w-6 text-right shrink-0">
                  {count}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="section-label mb-4">Отзывы гостей о сотруднике</p>
      {loading ? (
        <p className="text-bordeaux-dim text-sm">Загрузка отзывов…</p>
      ) : rated.length === 0 ? (
        <p className="text-bordeaux-dim text-sm">Пока нет отзывов.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {rated.map((record) => (
            <ReviewItem key={record.id} record={record} />
          ))}
        </div>
      )}
    </>
  );
}

function ReviewItem({ record }: { record: TastingRecord }) {
  const lot = getMergedLotById(record.lotId);

  return (
    <div className="border-t border-powder-line pt-4 first:border-t-0 first:pt-0">
      <div className="flex items-start justify-between gap-3 mb-1.5">
        <p className="text-sm text-bordeaux font-medium leading-tight">{lot?.name ?? 'Кофе'}</p>
        <StarRating value={record.baristaRating} label={`Оценка ${record.baristaRating} из 5`} />
      </div>
      <p className="text-[11px] text-bordeaux-mute mb-1">👤 NoName · Анонимный гость</p>
      <p className="text-xs text-bordeaux-dim mb-1">{record.baristaNote || 'Без комментария.'}</p>
      <p className="text-[11px] text-bordeaux-mute mt-1">{formatDate(record.createdAt)}</p>
    </div>
  );
}
