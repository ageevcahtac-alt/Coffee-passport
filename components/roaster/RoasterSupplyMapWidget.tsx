'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useCoffeeShops } from '@/lib/data/useCoffeeShops';
import { useCafeMenuEntries } from '@/lib/data/useCafeMenu';
import { syncCafeMenuEntriesForLots } from '@/lib/data/cafeMenuStore';
import type { CoffeeShop, Lot } from '@/lib/types/coffee';

// "Карта поставок" — every accredited coffee shop currently listing at
// least one of this roaster's lots as active on their own menu (see
// lib/data/cafeMenuStore.ts's is_active_in_cafe). One row per shop, via
// useCafeMenuEntries(shop.id) — a per-shop hook, so this has to render one
// child per shop rather than looping the hook inside a single component.
//
// The Supabase read itself, though, is ONE bulk call for every shop at
// once (syncCafeMenuEntriesForLots), not one per shop — see
// docs/reports/COFFEE_PASSPORT_PRODUCTION_READINESS_AUDIT.md: this used to be a real
// N+1 (one round trip per coffee shop in the entire system on every
// roaster dashboard load).
export function RoasterSupplyMapWidget({ myLots }: { myLots: Lot[] }) {
  const shops = useCoffeeShops();
  const myLotIds = new Set(myLots.map((lot) => lot.id));

  useEffect(() => {
    if (myLotIds.size > 0) void syncCafeMenuEntriesForLots(Array.from(myLotIds));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-fetch only when the roaster's own lot set changes
  }, [myLots.map((lot) => lot.id).join(',')]);

  if (myLotIds.size === 0) return null;

  return (
    <div className="mb-12">
      <div className="flex items-center justify-between gap-4 mb-4">
        <p className="section-label mb-0">Карта поставок</p>
        <Link href="/map" className="text-xs text-bordeaux-dim underline underline-offset-2 hover:text-bordeaux">
          Открыть карту →
        </Link>
      </div>
      <div className="flex flex-col gap-2">
        {shops.map((shop) => (
          <ShopSupplyRow key={shop.id} shop={shop} myLots={myLots} myLotIds={myLotIds} />
        ))}
      </div>
    </div>
  );
}

function ShopSupplyRow({
  shop,
  myLots,
  myLotIds,
}: {
  shop: CoffeeShop;
  myLots: Lot[];
  myLotIds: Set<string>;
}) {
  const entries = useCafeMenuEntries(shop.id);
  const activeLotNames = myLots
    .filter((lot) => myLotIds.has(lot.id) && entries[lot.id]?.isActive)
    .map((lot) => lot.name);

  if (activeLotNames.length === 0) return null;

  return (
    <div className="rounded-md border border-powder-line bg-surface px-4 py-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm text-bordeaux">{shop.name}</p>
          <p className="text-xs text-bordeaux-dim mt-0.5">{shop.city}</p>
        </div>
        <span className="data-value text-xs text-bordeaux shrink-0">
          {activeLotNames.length} {activeLotNames.length === 1 ? 'лот' : 'лотов'}
        </span>
      </div>
      <p className="text-xs text-bordeaux-dim mt-1.5">{activeLotNames.join(' · ')}</p>
    </div>
  );
}
