import type { TastingRecord } from '@/lib/types/coffee';
import { BREWING_METHODS, describeDrinkType } from '@/lib/types/coffee';
import { getMergedLotById } from '@/lib/data/lotsStore';
import { getRoasterById } from '@/lib/data/roasters';
import { getCoffeeShopById } from '@/lib/data/coffeeShops';
import { formatTastingDate } from '@/lib/utils/date';
import { summarizeTasting } from '@/lib/utils/tastingSummary';
import { StarRating } from './StarRating';

export function TastingRecordCard({
  record,
  onClick,
}: {
  record: TastingRecord;
  onClick?: () => void;
}) {
  const lot = getMergedLotById(record.lotId);
  const roaster = getRoasterById(record.roasterId);
  const shop = getCoffeeShopById(record.coffeeShopId);
  const brewingMethod = BREWING_METHODS.find((method) => method.id === record.brewingMethod);
  const summary = summarizeTasting(record);
  const drinkLabel = describeDrinkType(record);

  // П.3 живого прогона: a missing Lot must not hide the guest's own record
  // either — the card degrades to the lot's public id and drops the
  // lot-derived details (qGrade, crop year, descriptors) until the catalog
  // sync catches up. Roaster/shop cards are seed data; without them the
  // card has nothing honest to show, so the old drop stays for those.
  if (!roaster || !shop) return null;

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left rounded-md border border-powder-line bg-surface p-5
                 hover:border-coral transition-colors"
    >
      <div className="flex items-start justify-between gap-4 mb-3">
        <div>
          <h3 className="font-display text-xl text-ink leading-tight">{lot?.name ?? record.lotId}</h3>
          <p className="text-xs uppercase tracking-widest2 text-ink-dim mt-1">{roaster.name}</p>
        </div>
        {lot && <span className="data-value text-sm text-ink shrink-0">{lot.qGrade.toFixed(1)}</span>}
      </div>

      {drinkLabel && (
        <p className="text-xs uppercase tracking-widest2 text-ink mb-1.5">{drinkLabel}</p>
      )}

      <p className="text-sm text-ink mb-1">
        {shop.name} · {shop.city}
      </p>
      <p className="text-sm text-ink-dim mb-3">{brewingMethod?.label ?? record.brewingMethod}</p>

      <div className="mb-3">
        <StarRating value={record.rating} />
      </div>

      {summary && <p className="text-sm text-ink mb-2">{summary}</p>}

      {record.defects.length > 0 && (
        <p className="text-xs text-ink-dim mb-2">⚠ Дефекты: {record.defects.length}</p>
      )}

      {lot && lot.descriptors.length > 0 && (
        <p className="text-xs text-ink-dim mb-3">{lot.descriptors.join(' · ')}</p>
      )}

      <p className="text-xs text-ink-dim">
        Попробовано {formatTastingDate(record.createdAt)}
        {lot ? ` · урожай ${lot.cropYear}` : ''}
      </p>
    </button>
  );
}
