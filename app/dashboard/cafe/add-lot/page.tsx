'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useLots } from '@/lib/data/useLots';
import { syncLotsFromSupabase } from '@/lib/data/lotsStore';
import { useCafeMenuEntries } from '@/lib/data/useCafeMenu';
import { addLotToMenu } from '@/lib/data/cafeMenuStore';
import { getRoasterById } from '@/lib/data/roasters';
import { extractLotId } from '@/lib/utils/lotId';
import { useStaffSession } from '@/lib/auth/staffSession';
import type { Lot } from '@/lib/types/coffee';
import { listAllCanonicalLotStatuses } from '@/lib/data/canonicalLotStore';
import type { LotStatus } from '@/lib/types/database';

// Small, local duplicate of the same 4-entry status label map already
// repeated in components/roaster/CanonicalLotChain.tsx,
// CanonicalLotStatusControl.tsx and app/dashboard/roaster/page.tsx (Phase
// 4.5.3-4.5.5) — not worth a shared export for four literal strings.
const STATUS_LABELS: Record<LotStatus, string> = {
  draft: 'черновик',
  testing: 'тестируется',
  active: 'активен',
  archived: 'в архиве',
};

export default function AddLotPage() {
  const { cafeId } = useStaffSession();
  const activeShopId = cafeId ?? '';
  const lots = useLots();
  // Canonical Lot catalog (Stage 4 Phase 4.4) — see syncLotsFromSupabase's
  // own comment in lib/data/lotsStore.ts. No-op until migrations 0022-0025
  // are applied and the backfill script has been run.
  useEffect(() => {
    void syncLotsFromSupabase();
  }, []);
  const menuEntries = useCafeMenuEntries(activeShopId);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [justAdded, setJustAdded] = useState<Lot | null>(null);

  // Phase 4.5.6 — a Canonical Lot's lifecycle status, loaded once alongside
  // (not merged into) useLots()'s cache, purely to gate discovery here. A
  // Lot absent from this map (no canonical row at all — a purely local/seed
  // Lot that predates the canonical schema) is treated as if it had no
  // status gate at all, same as before this phase: only inRoasterCatalog
  // decides for it.
  const [canonicalStatuses, setCanonicalStatuses] = useState<Map<string, LotStatus>>(new Map());
  useEffect(() => {
    listAllCanonicalLotStatuses()
      .then(setCanonicalStatuses)
      .catch(() => {
        // Migrations not applied / offline — falls back to the pre-4.5.6
        // inRoasterCatalog-only gate below, same tolerance as
        // syncLotsFromSupabase above.
      });
  }, []);

  // Published for café ordering means: still in the roaster's own catalog
  // (inRoasterCatalog — unchanged, pre-existing rule) AND, as of Phase
  // 4.5.6, its lifecycle status is 'active' — a fresh Lot defaults to
  // 'draft' (see createCanonicalLot's own comment: "no finalized profile
  // yet"), so it must not be orderable the moment it's created. This check
  // only ever narrows the previous inRoasterCatalog-only gate: every lot
  // that already existed before this phase (all four seed/backfilled Lots)
  // already has status 'active', so nothing already relied upon by a real
  // café changes.
  function isPublishedForOrdering(lot: Lot): boolean {
    if (!lot.inRoasterCatalog) return false;
    const status = canonicalStatuses.get(lot.id);
    return status === undefined || status === 'active';
  }

  // A lot already on the shop's roster (active or toggled off) never shows
  // here again — re-adding it belongs on the menu screen's own toggle, not
  // this "bring in something new" flow.
  const available = lots
    .filter((lot) => !(lot.id in menuEntries) && isPublishedForOrdering(lot))
    .sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name));

  function addLot(lot: Lot) {
    addLotToMenu(activeShopId, lot.id);
    setJustAdded(lot);
    setCode('');
    setError('');
  }

  function handleCodeSubmit(event: FormEvent) {
    event.preventDefault();
    // Accepts a bare code or a pasted passport URL/path alike — see
    // extractLotId for why (QR codes encode the full URL).
    const lotId = extractLotId(code);
    if (!lotId) return;

    const found = lots.find((lot) => lot.id.toUpperCase() === lotId);
    if (!found) {
      setJustAdded(null);
      setError(`Лот с кодом «${code.trim()}» не найден в базе обжарщиков.`);
      return;
    }
    if (found.id in menuEntries) {
      setJustAdded(null);
      setError(`${found.name} уже в меню этой кофейни.`);
      return;
    }
    if (!found.inRoasterCatalog) {
      setJustAdded(null);
      setError(`${found.name} снят с производства обжарщиком — новые партии заказать нельзя.`);
      return;
    }
    const status = canonicalStatuses.get(found.id);
    if (status !== undefined && status !== 'active') {
      setJustAdded(null);
      setError(`${found.name} ещё не опубликован обжарщиком (статус: ${STATUS_LABELS[status]}).`);
      return;
    }
    addLot(found);
  }

  return (
    <main className="min-h-dvh px-6 py-16">
      <div className="max-w-md mx-auto w-full">
        <p className="text-xs uppercase tracking-widest2 text-bordeaux-dim font-body mb-2">
          Каталог обжарщиков
        </p>
        <h1 className="font-display text-2xl text-bordeaux mb-8">Добавить лот в меню</h1>

        <p className="section-label mb-4">📷 Сканировать QR-код нового лота</p>
        <div
          className="aspect-[3/2] w-full rounded-md border border-dashed border-powder-line
                     bg-surface flex flex-col items-center justify-center gap-2 mb-3"
          aria-hidden="true"
        >
          <span className="text-4xl">▢</span>
          <span className="text-xs text-bordeaux-dim">Наведите камеру на QR-код пачки</span>
        </div>
        <p className="text-xs text-bordeaux-dim mb-4">
          Демо-режим: камера появится позже. Пока введите код лота с этикетки вручную — он тот же,
          что закодирован в QR (например, LOT-XO-COL-004).
        </p>

        <form onSubmit={handleCodeSubmit} className="mb-10">
          <div className="flex gap-2">
            <input
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="LOT-XO-COL-004"
              className="flex-1 rounded-md border border-powder-line bg-surface px-4 py-3
                         text-sm data-value text-bordeaux placeholder:text-bordeaux-mute
                         focus:border-bordeaux"
            />
            <button
              type="submit"
              disabled={!code.trim()}
              className="inline-flex items-center justify-center rounded-md bg-bordeaux
                         text-surface font-body font-medium text-sm px-5
                         hover:bg-bordeaux-deep transition-colors
                         disabled:opacity-40 disabled:pointer-events-none"
            >
              Добавить
            </button>
          </div>
          {error && <p className="text-xs text-bordeaux-dim mt-2">⚠ {error}</p>}
          {justAdded && (
            <p className="text-xs text-bordeaux font-medium mt-2">
              ✓ {justAdded.name} добавлен в меню — регион «{justAdded.country}».
            </p>
          )}
        </form>

        <p className="section-label mb-4">Или выберите из каталога</p>

        {available.length === 0 ? (
          <p className="text-bordeaux-dim text-sm mb-8">
            Все доступные лоты уже добавлены в меню этой кофейни.
          </p>
        ) : (
          <div className="flex flex-col gap-4 mb-8">
            {available.map((lot) => (
              <CatalogLotRow key={lot.id} lot={lot} onAdd={() => addLot(lot)} />
            ))}
          </div>
        )}

        <Link href="/dashboard/cafe" className="text-sm text-bordeaux underline underline-offset-2">
          ← Назад в меню
        </Link>
      </div>
    </main>
  );
}

function CatalogLotRow({ lot, onAdd }: { lot: Lot; onAdd: () => void }) {
  const roaster = getRoasterById(lot.roasterId);

  return (
    <div className="rounded-md border border-powder-line bg-surface p-5">
      <div className="flex items-start justify-between gap-4 mb-2">
        <div>
          <h3 className="font-display text-lg text-bordeaux leading-tight">{lot.name}</h3>
          <p className="text-xs uppercase tracking-widest2 text-bordeaux-dim mt-1">
            {roaster?.name ?? 'Обжарщик не указан'} · {lot.country}
          </p>
        </div>
        <span className="data-value text-sm text-bordeaux shrink-0">{lot.qGrade.toFixed(1)}</span>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        {lot.variety && <span className="data-value text-[11px] text-bordeaux-dim">{lot.variety}</span>}
        {lot.process && <span className="data-value text-[11px] text-bordeaux-dim">{lot.process}</span>}
      </div>

      <button
        type="button"
        onClick={onAdd}
        className="inline-flex items-center justify-center rounded-md bg-bordeaux
                   text-surface font-body font-medium text-sm px-5 py-3
                   hover:bg-bordeaux-deep transition-colors"
      >
        Добавить в меню
      </button>
    </div>
  );
}
