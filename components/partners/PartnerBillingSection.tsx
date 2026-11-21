'use client';

import { useEffect, useState } from 'react';
import type { PartnerInvoiceStatusViewRow, PartnerProfileKindDb, PartnerProfileRow } from '@/lib/types/database';
import {
  formatBillingPeriod,
  formatRubles,
  getBillingReceiver,
  INVOICE_STATUS_LABELS,
  invoiceNeedsPayment,
  isBillingReceiverConfigured,
} from '@/lib/types/billing';
import { fetchPartnerInvoices, latestInvoice } from '@/lib/data/partnerBilling';
import { fetchPartnerProfile } from '@/lib/data/partnerProfiles';

// Раздел «Оплата участия» (0054) — кабинеты кофейни и обжарщика. Текущий
// счёт (последний период), реквизиты получателя для оплаты переводом и
// read-only история. Оплата вручную: админ отмечает её у себя — здесь
// партнёр только видит честные статусы (view partner_invoices_status_view
// уже посчитала просрочку). Неоплата ничего не отключает — только бейдж.

const STATUS_BADGE_CLASSES: Record<PartnerInvoiceStatusViewRow['effective_status'], string> = {
  issued: 'border-ink-300 bg-parchment-100 text-ink-700',
  paid: 'border-gold-400 bg-gold-400/10 text-ink-900',
  overdue: 'border-red-400 bg-red-400/10 text-red-800',
  cancelled: 'border-ink-200 bg-parchment-100 text-ink-400 line-through',
};

export function PartnerBillingSection({ kind, partnerRef }: { kind: PartnerProfileKindDb; partnerRef: string }) {
  const [profile, setProfile] = useState<PartnerProfileRow | null>(null);
  const [invoices, setInvoices] = useState<PartnerInvoiceStatusViewRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchPartnerProfile(kind, partnerRef), fetchPartnerInvoices(kind, partnerRef)]).then(
      ([profileResult, invoicesResult]) => {
        if (cancelled) return;
        setProfile(profileResult.row);
        setInvoices(invoicesResult.rows);
        // Ошибка любого из чтений — честный показ вместо маскировки под
        // «счетов нет» / «не собственная точка».
        setLoadError(profileResult.error ?? invoicesResult.error);
        setLoaded(true);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [kind, partnerRef]);

  if (!loaded) {
    return <p className="text-sm text-ink-400">Загрузка счетов…</p>;
  }

  if (loadError) {
    return (
      <p className="rounded-md border border-red-400 bg-red-400/10 px-4 py-3 text-sm text-red-800">
        Не удалось загрузить данные об оплате: {loadError}
      </p>
    );
  }

  if (profile?.is_own) {
    return (
      <div className="rounded-md border border-gold-400 bg-gold-400/10 p-5">
        <p className="section-label mb-2">Оплата участия</p>
        <p className="text-sm text-ink-900">Участие без оплаты — собственная точка.</p>
      </div>
    );
  }

  const current = latestInvoice(invoices ?? []);
  const needsPayment = (invoices ?? []).some(invoiceNeedsPayment);
  const receiver = getBillingReceiver();
  const receiverConfigured = isBillingReceiverConfigured(receiver);

  return (
    <div className="flex flex-col gap-8">
      {needsPayment && (
        <p className="rounded-md border border-red-400 bg-red-400/10 px-4 py-3 text-sm text-red-800">
          Требуется оплата — есть неоплаченный счёт за участие.
        </p>
      )}

      <div>
        <p className="section-label mb-3">Текущий счёт</p>
        {current ? (
          <div className="rounded-md border border-ink-200 bg-parchment-100 p-5">
            <div className="flex items-start justify-between gap-4 mb-2">
              <div>
                <p className="font-display text-lg text-ink-900">
                  {formatBillingPeriod(current.period)} · {formatRubles(current.amount_rubles)}
                </p>
                <p className="text-xs text-ink-400 mt-1">
                  Выставлен {new Date(current.issued_at).toLocaleDateString('ru-RU')}
                  {current.paid_at && ` · оплачен ${new Date(current.paid_at).toLocaleDateString('ru-RU')}`}
                </p>
              </div>
              <StatusBadge status={current.effective_status} />
            </div>
            {invoiceNeedsPayment(current) && (
              <>
                <p className="text-xs text-ink-700 mt-3 mb-2">
                  Оплатите банковским переводом по счёту. После перевода администратор отметит оплату — статус
                  обновится здесь.
                </p>
                {receiverConfigured ? (
                  <dl className="rounded-md border border-ink-200 bg-parchment-200 px-4 py-3 flex flex-col gap-1">
                    <ReceiverRow label="Получатель" value={receiver.name} />
                    <ReceiverRow label="ИНН" value={receiver.inn} />
                    <ReceiverRow label="Банк" value={receiver.bankName} />
                    <ReceiverRow label="Расчётный счёт" value={receiver.account} />
                    <ReceiverRow label="БИК" value={receiver.bik} />
                    <ReceiverRow label="Корсчёт" value={receiver.corrAccount} />
                  </dl>
                ) : (
                  <p className="rounded-md border border-dashed border-ink-300 bg-parchment-200 px-4 py-3 text-xs text-ink-500">
                    Реквизиты получателя пока не настроены — уточните счёт для оплаты у администратора.
                  </p>
                )}
              </>
            )}
            {current.comment && <p className="text-xs text-ink-500 mt-3">Комментарий: {current.comment}</p>}
          </div>
        ) : (
          <p className="text-sm text-ink-500">
            Счётов пока не выставлялось. Первый тестовый месяц — условная оплата, администратор выставит счёт
            в начале периода.
          </p>
        )}
      </div>

      <div>
        <p className="section-label mb-3">История счетов</p>
        {(invoices ?? []).length === 0 ? (
          <p className="text-sm text-ink-400">История пуста.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {(invoices ?? []).map((invoice) => (
              <li
                key={invoice.id}
                className="flex items-center justify-between gap-3 rounded-md border border-ink-200 bg-parchment-100 px-4 py-3"
              >
                <div>
                  <p className="text-sm text-ink-900">
                    {formatBillingPeriod(invoice.period)} · {formatRubles(invoice.amount_rubles)}
                  </p>
                  <p className="text-[11px] text-ink-400">
                    выставлен {new Date(invoice.issued_at).toLocaleDateString('ru-RU')}
                  </p>
                </div>
                <StatusBadge status={invoice.effective_status} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: PartnerInvoiceStatusViewRow['effective_status'] }) {
  return (
    <span className={`rounded-full border px-2.5 py-1 text-[11px] shrink-0 ${STATUS_BADGE_CLASSES[status]}`}>
      {INVOICE_STATUS_LABELS[status]}
    </span>
  );
}

function ReceiverRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-xs">
      <dt className="text-ink-400 shrink-0">{label}</dt>
      <dd className="data-value text-ink-900 text-right wrap-anywhere">{value}</dd>
    </div>
  );
}
