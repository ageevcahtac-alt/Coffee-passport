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

  if (!lot || !roaster || !shop) return null;

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left rounded-md border border-powder-line bg-surface p-5
                 hover:border-coral transition-colors"
    >
      <div className="flex items-start justify-between gap-4 mb-3">
        <div>
          <h3 className="font-display text-xl text-bordeaux leading-tight">{lot.name}</h3>
          <p className="text-xs uppercase tracking-widest2 text-bordeaux-dim mt-1">{roaster.name}</p>
        </div>
        <span className="data-value text-sm text-bordeaux shrink-0">{lot.qGrade.toFixed(1)}</span>
      </div>

      {drinkLabel && (
        <p className="text-xs uppercase tracking-widest2 text-bordeaux mb-1.5">{drinkLabel}</p>
      )}

      <p className="text-sm text-bordeaux mb-1">
        {shop.name} · {shop.city}
      </p>
      <p className="text-sm text-bordeaux-dim mb-3">{brewingMethod?.label ?? record.brewingMethod}</p>

      <div className="mb-3">
        <StarRating value={record.rating} />
      </div>

      {summary && <p className="text-sm text-bordeaux mb-2">{summary}</p>}

      {record.defects.length > 0 && (
        <p className="text-xs text-bordeaux-dim mb-2">⚠ Дефекты: {record.defects.length}</p>
      )}

      {lot.descriptors.length > 0 && (
        <p className="text-xs text-bordeaux-dim mb-3">{lot.descriptors.join(' · ')}</p>
      )}

      <p className="text-xs text-bordeaux-mute">
        Попробовано {formatTastingDate(record.createdAt)} · урожай {lot.cropYear}
      </p>
    </button>
  );
}
