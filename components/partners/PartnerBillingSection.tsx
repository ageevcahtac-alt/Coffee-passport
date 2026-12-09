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
  issued: 'border-bordeaux-mute bg-surface text-bordeaux',
  paid: 'border-coral bg-coral-light/10 text-bordeaux',
  overdue: 'border-error bg-error/10 text-error',
  cancelled: 'border-powder-line bg-surface text-bordeaux-dim line-through',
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
    return <p className="text-sm text-bordeaux-dim">Загрузка счетов…</p>;
  }

  if (loadError) {
    return (
      <p className="rounded-md border border-error bg-error/10 px-4 py-3 text-sm text-error">
        Не удалось загрузить данные об оплате: {loadError}
      </p>
    );
  }

  if (profile?.is_own) {
    return (
      <div className="rounded-md border border-coral bg-coral-light/10 p-5">
        <p className="section-label mb-2">Оплата участия</p>
        <p className="text-sm text-bordeaux">Участие без оплаты — собственная точка.</p>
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
        <p className="rounded-md border border-error bg-error/10 px-4 py-3 text-sm text-error">
          Требуется оплата — есть неоплаченный счёт за участие.
        </p>
      )}

      <div>
        <p className="section-label mb-3">Текущий счёт</p>
        {current ? (
          <div className="rounded-md border border-powder-line bg-surface p-5">
            <div className="flex items-start justify-between gap-4 mb-2">
              <div>
                <p className="font-display text-lg text-bordeaux">
                  {formatBillingPeriod(current.period)} · {formatRubles(current.amount_rubles)}
                </p>
                <p className="text-xs text-bordeaux-dim mt-1">
                  Выставлен {new Date(current.issued_at).toLocaleDateString('ru-RU')}
                  {current.paid_at && ` · оплачен ${new Date(current.paid_at).toLocaleDateString('ru-RU')}`}
                </p>
              </div>
              <StatusBadge status={current.effective_status} />
            </div>
            {invoiceNeedsPayment(current) && (
              <>
                <p className="text-xs text-bordeaux mt-3 mb-2">
                  Оплатите банковским переводом по счёту. После перевода администратор отметит оплату — статус
                  обновится здесь.
                </p>
                {receiverConfigured ? (
                  <dl className="rounded-md border border-powder-line bg-powder px-4 py-3 flex flex-col gap-1">
                    <ReceiverRow label="Получатель" value={receiver.name} />
                    <ReceiverRow label="ИНН" value={receiver.inn} />
                    <ReceiverRow label="Банк" value={receiver.bankName} />
                    <ReceiverRow label="Расчётный счёт" value={receiver.account} />
                    <ReceiverRow label="БИК" value={receiver.bik} />
                    <ReceiverRow label="Корсчёт" value={receiver.corrAccount} />
                  </dl>
                ) : (
                  <p className="rounded-md border border-dashed border-bordeaux-mute bg-powder px-4 py-3 text-xs text-bordeaux-dim">
                    Реквизиты получателя пока не настроены — уточните счёт для оплаты у администратора.
                  </p>
                )}
              </>
            )}
            {current.comment && <p className="text-xs text-bordeaux-dim mt-3">Комментарий: {current.comment}</p>}
          </div>
        ) : (
          <p className="text-sm text-bordeaux-dim">
            Счётов пока не выставлялось. Первый тестовый месяц — условная оплата, администратор выставит счёт
            в начале периода.
          </p>
        )}
      </div>

      <div>
        <p className="section-label mb-3">История счетов</p>
        {(invoices ?? []).length === 0 ? (
          <p className="text-sm text-bordeaux-dim">История пуста.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {(invoices ?? []).map((invoice) => (
              <li
                key={invoice.id}
                className="flex items-center justify-between gap-3 rounded-md border border-powder-line bg-surface px-4 py-3"
              >
                <div>
                  <p className="text-sm text-bordeaux">
                    {formatBillingPeriod(invoice.period)} · {formatRubles(invoice.amount_rubles)}
                  </p>
                  <p className="text-[11px] text-bordeaux-dim">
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
      <dt className="text-bordeaux-dim shrink-0">{label}</dt>
      <dd className="data-value text-bordeaux text-right wrap-anywhere">{value}</dd>
    </div>
  );
}
