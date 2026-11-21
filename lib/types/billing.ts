// Биллинг партнёров (0054) — единая точка изменения цен и сроков.
// Меняет значения владелец, одной строкой здесь; офлайн-тест
// supabase/partnerBillingMigration.test.ts следит, чтобы те же числа стояли
// в SQL-константах миграции 0054 (источник для расчёта счетов — там, эти
// константы — контракт/отображение; расхождение = красный тест).

export const BILLING_PRICE_RUBLES = 3000;
export const BILLING_FIRST_MONTH_PRICE_RUBLES = 100;
export const BILLING_GRACE_DAYS = 10;

// Реквизиты получателя платежей (банковский перевод по счёту) — из env,
// НЕ хардкод. Менять: .env.local (разработка) и переменные окружения
// Timeweb-деплоя (прод) — см. .env.example, блок «Billing».
export interface BillingReceiver {
  name: string;
  inn: string;
  bankName: string;
  account: string;
  bik: string;
  corrAccount: string;
}

// Плейсхолдер, когда env не заданы: форма честно показывает, что реквизиты
// не настроены, вместо выдуманных значений (пакет №5 — никаких фальшивых
// успехов).
export const BILLING_RECEIVER_PLACEHOLDER: BillingReceiver = {
  name: 'Получатель не настроен (NEXT_PUBLIC_BILLING_RECEIVER_NAME)',
  inn: '—',
  bankName: '—',
  account: '—',
  bik: '—',
  corrAccount: '—',
};

function env(name: string): string {
  const value = process.env[name];
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

export function getBillingReceiver(): BillingReceiver {
  const receiver: BillingReceiver = {
    name: env('NEXT_PUBLIC_BILLING_RECEIVER_NAME'),
    inn: env('NEXT_PUBLIC_BILLING_RECEIVER_INN'),
    bankName: env('NEXT_PUBLIC_BILLING_RECEIVER_BANK'),
    account: env('NEXT_PUBLIC_BILLING_RECEIVER_ACCOUNT'),
    bik: env('NEXT_PUBLIC_BILLING_RECEIVER_BIK'),
    corrAccount: env('NEXT_PUBLIC_BILLING_RECEIVER_CORR'),
  };
  return receiver.name ? receiver : BILLING_RECEIVER_PLACEHOLDER;
}

export function isBillingReceiverConfigured(receiver: BillingReceiver = getBillingReceiver()): boolean {
  return receiver.name !== BILLING_RECEIVER_PLACEHOLDER.name;
}

// ---------------------------------------------------------------------------
// Счета (partner_invoices, 0054)

export type InvoiceStoredStatus = 'issued' | 'paid' | 'overdue' | 'cancelled';
// Эффективный статус = хранимый, но 'issued' старше льготного срока читается
// как 'overdue' (считается на чтении в view partner_invoices_status_view —
// здесь только тип и подписи).
export type InvoiceEffectiveStatus = InvoiceStoredStatus;

export const INVOICE_STATUS_LABELS: Record<InvoiceEffectiveStatus, string> = {
  issued: 'выставлен',
  paid: 'оплачен',
  overdue: 'просрочен',
  cancelled: 'отменён',
};

export const INVOICE_PERIOD_PATTERN = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

export function isValidInvoicePeriod(period: string): boolean {
  return INVOICE_PERIOD_PATTERN.test(period);
}

// Текущий отчётный период 'YYYY-MM' — в локальном времени хоста (Москва).
export function currentBillingPeriod(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

// Подпись кнопки «Выставить счёт за <текущий месяц>» — человекочитаемо.
export function formatBillingPeriod(period: string): string {
  if (!isValidInvoicePeriod(period)) return period;
  const [year, month] = period.split('-');
  const months = [
    'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
    'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
  ];
  return `${months[Number(month) - 1]} ${year}`;
}

export interface PartnerInvoiceViewRow {
  id: string;
  partner_kind: 'cafe' | 'roastery';
  partner_ref: string;
  period: string;
  amount_rubles: number;
  status: InvoiceStoredStatus;
  effective_status: InvoiceEffectiveStatus;
  issued_at: string;
  paid_at: string | null;
  paid_marked_by: string | null;
  comment: string | null;
  created_at: string;
}

export function formatRubles(amount: number): string {
  return `${amount.toLocaleString('ru-RU')} ₽`;
}

// «Требуется оплата» — есть счёт в работе (issued или просрочен).
export function invoiceNeedsPayment(row: Pick<PartnerInvoiceViewRow, 'effective_status'>): boolean {
  return row.effective_status === 'issued' || row.effective_status === 'overdue';
}
