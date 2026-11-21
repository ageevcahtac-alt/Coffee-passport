'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRoasters } from '@/lib/data/useRoasters';
import { useCoffeeShops } from '@/lib/data/useCoffeeShops';
import {
  cancelInvoice,
  fetchAllPartnerInvoices,
  issueInvoice,
  issueInvoicesForAll,
  markInvoicePaid,
} from '@/lib/data/partnerBilling';
import { fetchAllPartnerProfiles } from '@/lib/data/partnerProfiles';
import {
  currentBillingPeriod,
  formatBillingPeriod,
  formatRubles,
  INVOICE_STATUS_LABELS,
  invoiceNeedsPayment,
} from '@/lib/types/billing';
import type { PartnerInvoiceStatusViewRow, PartnerProfileKindDb, PartnerProfileRow } from '@/lib/types/database';

const buttonClasses =
  'inline-flex items-center justify-center rounded-md bg-ink-900 text-parchment-100 font-body ' +
  'font-medium text-xs px-3 py-2 hover:bg-ink-800 transition-colors disabled:opacity-40 disabled:pointer-events-none';

const ghostButtonClasses =
  'inline-flex items-center justify-center rounded-md border border-ink-200 text-ink-700 font-body ' +
  'text-xs px-3 py-2 hover:border-gold-400 transition-colors disabled:opacity-40 disabled:pointer-events-none';

const STATUS_BADGE_CLASSES: Record<PartnerInvoiceStatusViewRow['effective_status'], string> = {
  issued: 'border-ink-300 bg-parchment-100 text-ink-700',
  paid: 'border-gold-400 bg-gold-400/10 text-ink-900',
  overdue: 'border-red-400 bg-red-400/10 text-red-800',
  cancelled: 'border-ink-200 bg-parchment-100 text-ink-400 line-through',
};

type KindFilter = 'all' | PartnerProfileKindDb;

interface PartnerEntry {
  key: string;
  kind: PartnerProfileKindDb;
  ref: string;
  name: string;
}

// Экран «Биллинг» (0054) — кабинет админа. Сводка по текущему периоду,
// выставление одному / всем активным, отметка оплаты и отмена (с
// комментарием), история счетов по партнёру, фильтр «только должники».
// Ошибки RPC показываются дословно; после каждой операции — перечитывание.
export function BillingAdminScreen() {
  const roasters = useRoasters();
  const coffeeShops = useCoffeeShops();

  const [invoices, setInvoices] = useState<PartnerInvoiceStatusViewRow[]>([]);
  const [profiles, setProfiles] = useState<Map<string, PartnerProfileRow>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [onlyDebtors, setOnlyDebtors] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [topMessage, setTopMessage] = useState('');
  const [topError, setTopError] = useState('');
  const [issuingAll, setIssuingAll] = useState(false);

  const period = currentBillingPeriod();

  const refresh = useCallback(async () => {
    const [invoiceResult, profileRows] = await Promise.all([fetchAllPartnerInvoices(), fetchAllPartnerProfiles()]);
    setInvoices(invoiceResult.rows);
    setLoadError(invoiceResult.error);
    setProfiles(new Map(profileRows.map((row) => [`${row.partner_kind}:${row.partner_ref}`, row])));
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const partners = useMemo<PartnerEntry[]>(
    () => [
      ...roasters.map((roaster) => ({ key: `roastery:${roaster.id}`, kind: 'roastery' as const, ref: roaster.id, name: roaster.name })),
      ...coffeeShops.map((shop) => ({ key: `cafe:${shop.id}`, kind: 'cafe' as const, ref: shop.id, name: shop.name })),
    ],
    [roasters, coffeeShops]
  );

  const invoicesByPartner = useMemo(() => {
    const map = new Map<string, PartnerInvoiceStatusViewRow[]>();
    for (const invoice of invoices) {
      const key = `${invoice.partner_kind}:${invoice.partner_ref}`;
      const bucket = map.get(key) ?? [];
      bucket.push(invoice);
      map.set(key, bucket);
    }
    // Внутри партнёра — по убыванию периода.
    for (const bucket of map.values()) bucket.sort((a, b) => b.period.localeCompare(a.period));
    return map;
  }, [invoices]);

  const visiblePartners = useMemo(() => {
    return partners.filter((partner) => {
      if (kindFilter !== 'all' && partner.kind !== kindFilter) return false;
      if (onlyDebtors) {
        const rows = invoicesByPartner.get(partner.key) ?? [];
        return rows.some(invoiceNeedsPayment);
      }
      return true;
    });
  }, [partners, kindFilter, onlyDebtors, invoicesByPartner]);

  async function handleIssueAll() {
    setIssuingAll(true);
    setTopMessage('');
    setTopError('');
    try {
      const result = await issueInvoicesForAll(period);
      if (!result.ok) {
        setTopError(result.error);
        return;
      }
      await refresh();
      setTopMessage(
        `Счета за ${formatBillingPeriod(period)}: выставлено ${result.issued}, ` +
          `уже было активных ${result.skippedExisting}, собственных точек пропущено ${result.skippedOwn}.`
      );
    } finally {
      setIssuingAll(false);
    }
  }

  if (!loaded) {
    return <p className="text-sm text-ink-400">Загрузка счетов…</p>;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={issuingAll} onClick={handleIssueAll} className={buttonClasses}>
          {issuingAll ? 'Выставляем…' : `Выставить всем за ${formatBillingPeriod(period)}`}
        </button>
        <div className="flex items-center gap-1 ml-auto">
          {(['all', 'cafe', 'roastery'] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setKindFilter(value)}
              className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                kindFilter === value
                  ? 'border-gold-400 bg-gold-400/10 text-ink-900 font-medium'
                  : 'border-ink-200 text-ink-500'
              }`}
            >
              {value === 'all' ? 'Все' : value === 'cafe' ? 'Кофейни' : 'Обжарщики'}
            </button>
          ))}
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-ink-700">
        <input
          type="checkbox"
          checked={onlyDebtors}
          onChange={(e) => setOnlyDebtors(e.target.checked)}
          className="rounded border-ink-200"
        />
        Только должники (выставлен / просрочен)
      </label>

      {topMessage && <p className="text-xs text-ink-700">{topMessage}</p>}
      {topError && <p className="text-xs text-red-700">{topError}</p>}
      {loadError && (
        <p className="rounded-md border border-red-400 bg-red-400/10 px-4 py-3 text-xs text-red-800">
          Не удалось загрузить счета: {loadError}
        </p>
      )}

      <div className="flex flex-col gap-3">
        {visiblePartners.length === 0 && <p className="text-sm text-ink-500">Партнёров по выбранному фильтру нет.</p>}
        {visiblePartners.map((partner) => {
          const rows = invoicesByPartner.get(partner.key) ?? [];
          const current = rows.find((row) => row.period === period) ?? null;
          const own = profiles.get(partner.key)?.is_own ?? false;
          const debtor = rows.some(invoiceNeedsPayment);
          return (
            <div key={partner.key} className="rounded-md border border-ink-200 bg-parchment-100 p-4">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <h3 className="font-display text-base text-ink-900 leading-tight flex-1">{partner.name}</h3>
                <span className="data-value text-[11px] text-ink-400">
                  {partner.kind === 'cafe' ? 'кофейня' : 'обжарщик'}
                </span>
                {own && (
                  <span className="rounded-full border border-gold-400 bg-gold-400/10 px-2.5 py-0.5 text-[11px] text-ink-900">
                    собственная точка
                  </span>
                )}
                {debtor && (
                  <span className="rounded-full border border-red-400 bg-red-400/10 px-2.5 py-0.5 text-[11px] text-red-800">
                    требуется оплата
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-700 mb-3">
                {current ? (
                  <>
                    <span>
                      {formatBillingPeriod(current.period)} · {formatRubles(current.amount_rubles)}
                    </span>
                    <span className={`rounded-full border px-2 py-0.5 ${STATUS_BADGE_CLASSES[current.effective_status]}`}>
                      {INVOICE_STATUS_LABELS[current.effective_status]}
                    </span>
                    <span className="text-ink-400">выставлен {new Date(current.issued_at).toLocaleDateString('ru-RU')}</span>
                    {current.paid_at && (
                      <span className="text-ink-400">оплачен {new Date(current.paid_at).toLocaleDateString('ru-RU')}</span>
                    )}
                  </>
                ) : (
                  <span className="text-ink-400">за {formatBillingPeriod(period)} счёт не выставлен</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 mb-2">
                {!own && !current && (
                  <IssueButton kind={partner.kind} partnerRef={partner.ref} period={period} onDone={refresh} />
                )}
                <button
                  type="button"
                  onClick={() => setExpanded((value) => (value === partner.key ? null : partner.key))}
                  className="text-xs text-ink-700 underline underline-offset-2 hover:text-ink-900"
                >
                  {expanded === partner.key ? 'Свернуть историю' : `История счетов (${rows.length})`}
                </button>
              </div>

              {expanded === partner.key && <InvoiceHistory rows={rows} onChanged={refresh} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function IssueButton({
  kind,
  partnerRef,
  period,
  onDone,
}: {
  kind: PartnerProfileKindDb;
  partnerRef: string;
  period: string;
  onDone: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleIssue() {
    setBusy(true);
    setError('');
    try {
      const result = await issueInvoice(kind, partnerRef, period);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      await onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" disabled={busy} onClick={handleIssue} className={ghostButtonClasses}>
        {busy ? 'Выставляем…' : `Выставить счёт за ${formatBillingPeriod(period)}`}
      </button>
      {error && <span className="text-[11px] text-red-700">{error}</span>}
    </span>
  );
}

function InvoiceHistory({ rows, onChanged }: { rows: PartnerInvoiceStatusViewRow[]; onChanged: () => Promise<void> }) {
  if (rows.length === 0) {
    return <p className="text-xs text-ink-400">Счетов не было.</p>;
  }
  return (
    <ul className="flex flex-col gap-2 border-t border-ink-200 pt-3">
      {rows.map((row) => (
        <li key={row.id} className="rounded-md border border-ink-200 bg-parchment-200 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-700">
            <span className="font-medium">
              {formatBillingPeriod(row.period)} · {formatRubles(row.amount_rubles)}
            </span>
            <span className={`rounded-full border px-2 py-0.5 ${STATUS_BADGE_CLASSES[row.effective_status]}`}>
              {INVOICE_STATUS_LABELS[row.effective_status]}
            </span>
            <span className="text-ink-400">выставлен {new Date(row.issued_at).toLocaleDateString('ru-RU')}</span>
            {row.paid_at && <span className="text-ink-400">оплачен {new Date(row.paid_at).toLocaleDateString('ru-RU')}</span>}
            {row.comment && <span className="text-ink-400">комментарий: {row.comment}</span>}
          </div>
          {invoiceNeedsPayment(row) && <InvoiceActions invoiceId={row.id} onChanged={onChanged} />}
        </li>
      ))}
    </ul>
  );
}

function InvoiceActions({ invoiceId, onChanged }: { invoiceId: string; onChanged: () => Promise<void> }) {
  const [mode, setMode] = useState<'none' | 'pay' | 'cancel'>('none');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setBusy(true);
    setError('');
    try {
      const result = await action();
      if (!result.ok) {
        setError(result.error ?? 'Не удалось выполнить действие.');
        return;
      }
      setMode('none');
      setComment('');
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setMode(mode === 'pay' ? 'none' : 'pay')}
          className={ghostButtonClasses}
        >
          Отметить оплаченным
        </button>
        <button
          type="button"
          onClick={() => setMode(mode === 'cancel' ? 'none' : 'cancel')}
          className={ghostButtonClasses}
        >
          Отменить счёт
        </button>
      </div>
      {mode !== 'none' && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Комментарий (необязательно)"
            className="flex-1 min-w-40 rounded-md border border-ink-200 bg-parchment-100 px-3 py-1.5 text-xs text-ink-900 placeholder:text-ink-300"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => (mode === 'pay' ? markInvoicePaid(invoiceId, comment) : cancelInvoice(invoiceId, comment)))}
            className={buttonClasses}
          >
            {busy ? 'Сохраняем…' : mode === 'pay' ? 'Подтвердить оплату' : 'Подтвердить отмену'}
          </button>
        </div>
      )}
      {error && <p className="text-[11px] text-red-700">{error}</p>}
    </div>
  );
}
