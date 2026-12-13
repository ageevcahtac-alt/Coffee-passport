'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useJourney } from '@/lib/journey/useJourney';
import { getMergedLotById, syncLotsFromSupabase } from '@/lib/data/lotsStore';
import { useLots } from '@/lib/data/useLots';
import { consumePinJustActivated } from '@/lib/journey/mapFlag';
import { useCurrentUser } from '@/lib/auth/currentUser';
import { CoffeeJourney } from '@/components/coffee/CoffeeJourney';
import { EventsBoard } from '@/components/coffee/EventsBoard';
import {
  CoffeeBeltMap,
  type ActivatedPin,
  type SelectedPin,
} from '@/components/coffee/CoffeeBeltMap';
import { TrophyShelf } from '@/components/coffee/TrophyShelf';
import { BarUpdatesPanel } from '@/components/coffee/BarUpdatesPanel';
import { ScanLotModal } from '@/components/coffee/ScanLotModal';
import { CoffeeShopProfileCard } from '@/components/coffee/CoffeeShopProfileCard';
import { TastingRecordCard } from '@/components/coffee/TastingRecordCard';
import { TastingDetailModal } from '@/components/coffee/TastingDetailModal';
import { TastePassportCard } from '@/components/coffee/TastePassportCard';
import { UntastedShopLots, type UntastedShopLot } from '@/components/coffee/UntastedShopLots';
import { untastedShopLotIds } from '@/lib/journey/shopLotsStore';
import { getRoasterById } from '@/lib/data/roasters';
import type { TastingRecord } from '@/lib/types/coffee';

export default function JourneyPage() {
  const { userId, ready } = useCurrentUser();
  // Checkins can arrive before their non-seed lots on a new device. Keep
  // this parent subscribed so the map and history re-render after sync.
  useLots();
  useEffect(() => {
    void syncLotsFromSupabase();
  }, []);
  // Scoped to the resolved account/anonymous-device id — this store is one
  // flat local array with no server-side per-account partition, so without
  // this filter a second account signed in on the same browser would see
  // the first account's entire tasting history. See lib/journey/userScope.ts
  // for the complementary purge-on-account-switch guard.
  const records = useJourney().filter((record) => record.userId === userId);
  const [scanOpen, setScanOpen] = useState(false);
  // Clicking a pin ON THE MAP shows just that pin's latest lot; clicking its
  // twin badge in the trophy shelf shows the full coffee shop profile — two
  // independent selections per the task's "карта vs трофеи" interaction split.
  const [selectedMapPin, setSelectedMapPin] = useState<SelectedPin | null>(null);
  const [selectedTrophyShopId, setSelectedTrophyShopId] = useState<string | null>(null);
  const [justActivatedPin, setJustActivatedPin] = useState<SelectedPin | null>(null);
  const [openRecord, setOpenRecord] = useState<TastingRecord | null>(null);

  // Consumes the one-shot flag set by the taste flow — guard with a ref
  // since consumePinJustActivated deletes as it reads, and React Strict
  // Mode double-invokes effects in dev (see the passport page for the same
  // pattern and why it matters).
  const activationChecked = useRef(false);
  useEffect(() => {
    if (!activationChecked.current) {
      activationChecked.current = true;
      const pin = consumePinJustActivated();
      if (pin) {
        setJustActivatedPin(pin);
        setSelectedMapPin(pin);
      }
    }
  }, []);

  // A pin is one (country, coffee shop) check-in — pins are colored and
  // grouped by shop brand, so tasting the same country at two different
  // shops drops two pins, while re-tasting different lots at the same shop
  // in that country stays one.
  const pinKeys = new Set<string>();
  const pins: ActivatedPin[] = [];
  for (const record of records) {
    const lot = getMergedLotById(record.lotId);
    if (!lot) continue;
    const key = `${lot.country}::${record.coffeeShopId}`;
    if (pinKeys.has(key)) continue;
    pinKeys.add(key);
    pins.push({
      country: lot.country,
      coffeeShopId: record.coffeeShopId,
      justActivated:
        justActivatedPin?.country === lot.country &&
        justActivatedPin?.coffeeShopId === record.coffeeShopId,
    });
  }

  const latestPinRecord = selectedMapPin
    ? [...records]
        .filter((record) => {
          if (record.coffeeShopId !== selectedMapPin.coffeeShopId) return false;
          return getMergedLotById(record.lotId)?.country === selectedMapPin.country;
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0] ?? null
    : null;

  // Not resolved yet (identity comes from a client-side effect — see
  // CurrentUserProvider) — bail out rather than render against a
  // momentarily-null userId, same "wait for the client" pattern used for
  // localStorage-backed reads elsewhere in this app.
  if (!ready || !userId) return null;

  // Opened via "Я в магазине", cupping deferred — see lib/journey/shopLotsStore.ts.
  const untastedLots: UntastedShopLot[] = [];
  for (const lotId of untastedShopLotIds(userId, records)) {
    const lot = getMergedLotById(lotId);
    if (lot) {
      untastedLots.push({
        lotId,
        lotName: lot.name,
        roasterName: getRoasterById(lot.roasterId)?.name ?? lot.roasterId,
      });
    }
  }

  return (
    <main className="min-h-dvh flex flex-col px-6 py-16">
      <BarUpdatesPanel />

      <div className="max-w-md mx-auto w-full mb-6">
        <h1 className="font-display text-3xl leading-[1.1] text-ink mb-2">
          Моё кофейное путешествие
        </h1>
        <p className="text-ink-dim text-base mb-6">
          Кофейный пояс Земли — рассейте туман, дегустируя лоты вслепую.
        </p>
        <button
          type="button"
          onClick={() => setScanOpen(true)}
          className="inline-flex items-center justify-center w-full min-h-11 rounded-md bg-coral-cta
                     text-surface font-body font-medium text-base px-6 py-4
                     hover:bg-coral-cta-hover transition-colors"
        >
          📷 Отсканировать новый лот
        </button>
        <Link
          href="/journey/cuppings"
          className="inline-flex items-center justify-center w-full min-h-11 rounded-md border border-powder-line
                     text-ink font-body font-medium text-base px-6 py-3.5 mt-2
                     hover:bg-powder-deep transition-colors"
        >
          📝 Мои каппинги
        </Link>
      </div>

      {untastedLots.length > 0 && (
        <div className="max-w-md mx-auto w-full mb-6">
          <p className="section-label mb-4">Отложенный каппинг</p>
          <UntastedShopLots lots={untastedLots} />
        </div>
      )}

      {records.length > 0 && (
        <div className="max-w-md mx-auto w-full mb-6">
          <TastePassportCard records={records} />
        </div>
      )}

      <div className="max-w-md mx-auto w-full mb-4">
        <CoffeeBeltMap
          pins={pins}
          selectedPin={selectedMapPin}
          onSelectPin={(pin) =>
            setSelectedMapPin((prev) =>
              prev?.country === pin.country && prev?.coffeeShopId === pin.coffeeShopId ? null : pin
            )
          }
        />
      </div>

      {latestPinRecord && (
        <div
          key={`${selectedMapPin?.country}::${selectedMapPin?.coffeeShopId}`}
          className="max-w-md mx-auto w-full mb-6 reveal-rise"
        >
          <TastingRecordCard record={latestPinRecord} onClick={() => setOpenRecord(latestPinRecord)} />
        </div>
      )}

      <div className="max-w-md mx-auto w-full mb-4">
        <TrophyShelf
          pins={pins}
          selectedShopId={selectedTrophyShopId}
          onSelectShop={(coffeeShopId) =>
            setSelectedTrophyShopId((prev) => (prev === coffeeShopId ? null : coffeeShopId))
          }
        />
      </div>

      {selectedTrophyShopId && (
        <div key={selectedTrophyShopId} className="max-w-md mx-auto w-full mb-6 reveal-rise">
          <CoffeeShopProfileCard coffeeShopId={selectedTrophyShopId} records={records} />
        </div>
      )}

      {records.length > 0 && (
        <div className="mt-2 mb-10">
          <CoffeeJourney records={records} />
        </div>
      )}

      <div className="max-w-2xl mx-auto w-full">
        <p className="section-label mb-4 max-w-md mx-auto">Ближайшие мероприятия</p>
        <EventsBoard fullHeight={false} />
      </div>

      {scanOpen && <ScanLotModal onClose={() => setScanOpen(false)} />}
      {openRecord && (
        <TastingDetailModal record={openRecord} onClose={() => setOpenRecord(null)} />
      )}
    </main>
  );
}
