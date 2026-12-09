'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { downloadLotQrPdf } from '@/lib/utils/qrPdf';
import { useLots } from '@/lib/data/useLots';
import { useAnonymizedCheckins } from '@/lib/data/useAnonymizedCheckins';
import { getRoasterById } from '@/lib/data/roasters';
import { saveLot, syncLotsFromSupabase } from '@/lib/data/lotsStore';
import { ROAST_TYPE_LABELS, type Lot } from '@/lib/types/coffee';
import type { AnonymizedCheckin } from '@/lib/data/checkinsRoasterView';
import { LotGuestAnalytics } from '@/components/roaster/LotGuestAnalytics';
import { CommunityHighlights } from '@/components/coffee/CommunityHighlights';
import { RoasterSupplyMapWidget } from '@/components/roaster/RoasterSupplyMapWidget';
import { CatalogHierarchy } from '@/components/coffee/CatalogHierarchy';
import { ProductionNavLink } from '@/components/orders/ProductionNavLink';
import { useStaffSession } from '@/lib/auth/staffSession';
import {
  resolveRoasterUuid,
  listCanonicalLotsForRoaster,
  findCanonicalLotByPublicId,
  updateCanonicalLotFields,
} from '@/lib/data/canonicalLotStore';
import type { LotStatus } from '@/lib/types/database';

type CatalogTab = 'active' | 'archived';

// Small, local duplicate of CanonicalLotChain's/CanonicalLotStatusControl's
// own status labels (Phase 4.5.3/4.5.4) rather than a shared export — four
// literal strings aren't worth coupling this file to those.
const STATUS_LABELS: Record<LotStatus, string> = {
  draft: 'Черновик',
  testing: 'Тестируется',
  active: 'Активен',
  archived: 'В архиве',
};

export default function RoasterDashboardPage() {
  const { roasterId } = useStaffSession();
  const lots = useLots();
  // Canonical Lot catalog (Stage 4 Phase 4.4) — see syncLotsFromSupabase's
  // own comment in lib/data/lotsStore.ts. No-op until migrations 0022-0025
  // are applied and the backfill script has been run.
  useEffect(() => {
    void syncLotsFromSupabase();
  }, []);
  const { checkins, loading: checkinsLoading } = useAnonymizedCheckins();
  const roaster = roasterId ? getRoasterById(roasterId) : undefined;
  const myLots = lots.filter((lot) => lot.roasterId === roasterId);

  // Phase 4.5.5 — the local Lot type (and this list's Active/Archived tabs)
  // has no `status` concept at all; it only tracks inRoasterCatalog. Loaded
  // separately, read-only, purely for display — never merged into useLots()'s
  // cache, never affects which tab a Lot appears in or any café/passport
  // gating (that remains inRoasterCatalog-only, unchanged by this phase).
  const [canonicalStatuses, setCanonicalStatuses] = useState<Map<string, LotStatus>>(new Map());
  useEffect(() => {
    if (!roasterId) return;
    let cancelled = false;
    resolveRoasterUuid(roasterId).then((uuid) => {
      if (cancelled || !uuid) return;
      listCanonicalLotsForRoaster(uuid)
        .then((canonicalLots) => {
          if (cancelled) return;
          setCanonicalStatuses(new Map(canonicalLots.map((lot) => [lot.publicId, lot.status])));
        })
        .catch(() => {
          // Migrations not applied / offline — dashboard still works with no
          // status badges shown, same tolerance as syncLotsFromSupabase above.
        });
    });
    return () => {
      cancelled = true;
    };
  }, [roasterId]);

  const [tab, setTab] = useState<CatalogTab>('active');

  // "Снять с обжарки" only flips Lot.inRoasterCatalog — it never touches
  // check-in history or a guest's already-saved passport (see the field's
  // own doc comment in lib/types/coffee.ts), so archiving here is safe to
  // undo any time without losing anything.
  const activeLots = myLots.filter((lot) => lot.inRoasterCatalog);
  const archivedLots = myLots.filter((lot) => !lot.inRoasterCatalog);
  const shownLots = tab === 'active' ? activeLots : archivedLots;

  // Phase 4.5.11 — this used to only call saveLot(), which writes the
  // local override cache and nothing else: the actual canonical
  // `lots.in_roaster_catalog` column never changed, unlike the full edit-page
  // save (Phase 4.5.4's handleSave, which already syncs this same field).
  // That meant this quick toggle silently diverged from Supabase the moment
  // a second device/browser read the canonical row directly (e.g. this same
  // dashboard's own canonicalStatuses fetch, or a future canonical-only
  // reader) — exactly the "legacy cache as source of truth" risk this phase
  // was asked to check for. saveLot still runs first and unconditionally, so
  // the toggle's local-first UX is unchanged even if the Supabase write
  // below fails; LotRow surfaces that failure inline (see its own
  // handleToggle) rather than silently losing it.
  async function toggleCatalog(lot: Lot) {
    const nextValue = !lot.inRoasterCatalog;
    saveLot({ ...lot, inRoasterCatalog: nextValue });
    const canonicalLot = await findCanonicalLotByPublicId(lot.id);
    if (canonicalLot) {
      await updateCanonicalLotFields(canonicalLot.id, { inRoasterCatalog: nextValue });
    }
  }

  return (
    <main className="min-h-dvh px-6 py-16">
      <div className="max-w-2xl mx-auto w-full">
        <div className="flex items-start justify-between gap-4 mb-10">
          <div>
            <p className="text-xs uppercase tracking-widest2 text-bordeaux-dim font-body mb-2">
              {roaster?.name ?? 'Обжарщик'}
            </p>
            <h1 className="font-display text-3xl text-bordeaux">Лоты</h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
              <ProductionNavLink />
              <Link
                href="/dashboard/roaster/equipment"
                className="text-xs text-bordeaux-dim underline underline-offset-2 hover:text-bordeaux"
              >
                ⚙️ Оборудование ростерии
              </Link>
              <Link
                href="/dashboard/roaster/partner-card"
                className="text-xs text-bordeaux-dim underline underline-offset-2 hover:text-bordeaux"
              >
                🏢 Карточка предприятия
              </Link>
              <Link
                href="/dashboard/roaster/billing"
                className="text-xs text-bordeaux-dim underline underline-offset-2 hover:text-bordeaux"
              >
                💳 Оплата участия
              </Link>
              <Link
                href="/map"
                className="text-xs text-bordeaux-dim underline underline-offset-2 hover:text-bordeaux"
              >
                🗺️ Карта кофеен
              </Link>
            </div>
          </div>
          <Link
            href="/dashboard/roaster/new"
            className="inline-flex items-center justify-center rounded-md bg-bordeaux
                       text-surface font-body font-medium text-sm px-5 py-3
                       hover:bg-bordeaux-deep transition-colors shrink-0"
          >
            + Добавить лот
          </Link>
        </div>

        <CommunityHighlights scopeLots={myLots} canApprove />

        <RoasterSupplyMapWidget myLots={myLots} />

        <div role="tablist" aria-label="Каталог лотов" className="flex gap-1.5 mb-6">
          <TabButton
            active={tab === 'active'}
            onClick={() => setTab('active')}
            label={`Активные лоты (${activeLots.length})`}
          />
          <TabButton
            active={tab === 'archived'}
            onClick={() => setTab('archived')}
            label={`Архив / Сняты с обжарки (${archivedLots.length})`}
          />
        </div>

        {shownLots.length === 0 ? (
          <p className="text-bordeaux-dim text-sm">
            {myLots.length === 0
              ? 'Пока нет ни одного лота. Добавьте первый, чтобы сгенерировать его паспорт.'
              : tab === 'active'
                ? 'Все лоты сейчас в архиве.'
                : 'Архив пуст — сюда попадают лоты, снятые с обжарки.'}
          </p>
        ) : (
          <CatalogHierarchy
            lots={shownLots}
            renderLot={(lot) => (
              <LotRow
                lot={lot}
                checkins={checkins}
                loading={checkinsLoading}
                onToggleCatalog={() => toggleCatalog(lot)}
                canonicalStatus={canonicalStatuses.get(lot.id) ?? null}
              />
            )}
          />
        )}
      </div>
    </main>
  );
}

function TabButton({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-xs transition-colors
                  ${active ? 'border-coral bg-coral-light/10 text-bordeaux font-medium' : 'border-powder-line text-bordeaux-dim'}`}
    >
      {label}
    </button>
  );
}

function LotRow({
  lot,
  checkins,
  loading,
  onToggleCatalog,
  canonicalStatus,
}: {
  lot: Lot;
  checkins: AnonymizedCheckin[];
  loading: boolean;
  onToggleCatalog: () => Promise<void>;
  // null: no canonical row for this Lot yet (or still loading) — no badge.
  canonicalStatus: LotStatus | null;
}) {
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [catalogSyncError, setCatalogSyncError] = useState<string | null>(null);
  // Production readiness hardening (docs/reports/COFFEE_PASSPORT_PRODUCTION_READINESS_AUDIT.md):
  // there was no in-flight guard here at all — rapidly clicking the switch
  // fires overlapping updateCanonicalLotFields requests for the same Lot,
  // and whichever response happens to arrive last (not whichever click was
  // last) silently decides the final in_roaster_catalog value in Supabase,
  // with no error shown since each individual request "succeeds" on its
  // own. This gates the switch itself while a request is outstanding.
  const [togglingCatalog, setTogglingCatalog] = useState(false);
  const roaster = getRoasterById(lot.roasterId);

  async function handleToggleCatalog() {
    if (togglingCatalog) return;
    setTogglingCatalog(true);
    setCatalogSyncError(null);
    try {
      await onToggleCatalog();
    } catch {
      setCatalogSyncError('Не удалось сохранить в каноническом каталоге — попробуйте ещё раз.');
    } finally {
      setTogglingCatalog(false);
    }
  }

  async function handleDownloadPdf() {
    setDownloadingPdf(true);
    try {
      await downloadLotQrPdf({
        lotId: lot.id,
        lotName: lot.name,
        roasterName: roaster?.name ?? 'Обжарщик',
        url: `${window.location.origin}/passport/${lot.id}`,
      });
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function handleCopyLink() {
    const url = `${window.location.origin}/passport/${lot.id}`;

    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable (permissions, insecure context) — the QR
      // below still gives a way to share the link.
    }

    if (!qrUrl) {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 240,
        margin: 2,
        color: { dark: '#722F37', light: '#F7EDE8' },
      });
      setQrUrl(dataUrl);
    }
  }

  return (
    <div className="rounded-md border border-powder-line bg-powder p-5">
      <div className="flex items-start justify-between gap-4 mb-2">
        <div>
          <h3 className="font-display text-lg text-bordeaux leading-tight">{lot.name}</h3>
          <p className="text-xs text-bordeaux-dim mt-1">
            {lot.country} · {lot.region}
          </p>
        </div>
        <span className="data-value text-sm text-bordeaux shrink-0">{lot.qGrade.toFixed(1)}</span>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <span
          className="rounded-full border border-coral text-bordeaux text-[11px]
                     uppercase tracking-widest2 px-2.5 py-1"
        >
          {ROAST_TYPE_LABELS[lot.roastType]}
        </span>
        <span className="data-value text-[11px] text-bordeaux-dim">{lot.cropYear}</span>
        <span className="data-value text-[11px] text-bordeaux-mute">{lot.id}</span>
        {!lot.inRoasterCatalog && (
          <span
            className="rounded-full border border-dashed border-bordeaux-mute bg-surface
                       text-bordeaux-dim text-[11px] px-2.5 py-1"
          >
            В архиве
          </span>
        )}
        {canonicalStatus && canonicalStatus !== 'active' && (
          <span
            className="rounded-full border border-bordeaux-mute bg-surface
                       text-bordeaux-dim text-[11px] px-2.5 py-1"
          >
            Статус: {STATUS_LABELS[canonicalStatus]}
          </span>
        )}
      </div>

      <div className="rounded-md border border-powder-line bg-surface px-4 py-3 mb-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm text-bordeaux">
              {lot.inRoasterCatalog ? 'В каталоге обжарщика' : 'Снят с обжарки'}
            </p>
            <p className="text-xs text-bordeaux-dim">
              {lot.inRoasterCatalog
                ? 'Кофейни могут заказать этот лот в меню.'
                : 'Кофейни не смогут заказать этот лот заново — уже добавленные меню не затронуты.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={lot.inRoasterCatalog}
            aria-label="Снять с обжарки"
            onClick={handleToggleCatalog}
            disabled={togglingCatalog}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full
                        transition-colors disabled:opacity-60 ${lot.inRoasterCatalog ? 'bg-bordeaux' : 'bg-powder-line'}`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-surface
                          transition-transform ${lot.inRoasterCatalog ? 'translate-x-6' : 'translate-x-1'}`}
            />
          </button>
        </div>
        {catalogSyncError && <p className="text-xs text-error mt-2">{catalogSyncError}</p>}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-2">
        <Link
          href={`/dashboard/roaster/${lot.id}/edit`}
          className="text-sm text-bordeaux underline underline-offset-2 hover:text-bordeaux"
        >
          Редактировать
        </Link>
        <Link
          href={`/passport/${lot.id}?preview=1`}
          className="text-sm text-bordeaux underline underline-offset-2 hover:text-bordeaux"
        >
          Предпросмотр паспорта
        </Link>
        <button
          type="button"
          onClick={handleCopyLink}
          className="text-sm text-bordeaux underline underline-offset-2 hover:text-bordeaux"
        >
          {copied ? 'Ссылка скопирована!' : 'Скопировать ссылку / QR'}
        </button>
        <button
          type="button"
          onClick={handleDownloadPdf}
          disabled={downloadingPdf}
          className="text-sm text-bordeaux underline underline-offset-2 hover:text-bordeaux
                     disabled:opacity-40 disabled:pointer-events-none"
        >
          {downloadingPdf ? 'Готовим PDF…' : 'Скачать QR (PDF)'}
        </button>
      </div>

      {qrUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- small client-generated data URL, not a Next-optimizable asset
        <div className="mt-4 flex items-center gap-3">
          <img
            src={qrUrl}
            alt={`QR-код паспорта лота ${lot.name}`}
            className="w-24 h-24 rounded-md border border-powder-line"
          />
          <p className="text-xs text-bordeaux-dim">Отсканируйте, чтобы открыть паспорт лота</p>
        </div>
      )}

      <LotGuestAnalytics lot={lot} checkins={checkins} loading={loading} />
    </div>
  );
}
