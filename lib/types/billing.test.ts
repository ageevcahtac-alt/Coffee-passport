import { describe, expect, it } from 'vitest';
import {
  BILLING_FIRST_MONTH_PRICE_RUBLES,
  BILLING_GRACE_DAYS,
  BILLING_PRICE_RUBLES,
  BILLING_RECEIVER_PLACEHOLDER,
  currentBillingPeriod,
  formatBillingPeriod,
  formatRubles,
  getBillingReceiver,
  invoiceNeedsPayment,
  isBillingReceiverConfigured,
  isValidInvoicePeriod,
} from './billing';

describe('константы биллинга (0054)', () => {
  it('базовая цена, тестовый месяц и льготный срок на месте', () => {
    expect(BILLING_PRICE_RUBLES).toBe(3000);
    expect(BILLING_FIRST_MONTH_PRICE_RUBLES).toBe(100);
    expect(BILLING_GRACE_DAYS).toBe(10);
  });
});

describe('isValidInvoicePeriod (YYYY-MM)', () => {
  it('принимает корректные периоды', () => {
    expect(isValidInvoicePeriod('2026-11')).toBe(true);
    expect(isValidInvoicePeriod('2026-01')).toBe(true);
    expect(isValidInvoicePeriod('2026-12')).toBe(true);
  });
  it('отклоняет месяц 00/13, короткий год и мусор', () => {
    expect(isValidInvoicePeriod('2026-00')).toBe(false);
    expect(isValidInvoicePeriod('2026-13')).toBe(false);
    expect(isValidInvoicePeriod('26-11')).toBe(false);
    expect(isValidInvoicePeriod('2026-1')).toBe(false);
    expect(isValidInvoicePeriod('ноябрь 2026')).toBe(false);
  });
});

describe('currentBillingPeriod', () => {
  it('формирует YYYY-MM локальной даты', () => {
    expect(currentBillingPeriod(new Date(2026, 10, 21))).toBe('2026-11'); // ноябрь 2026
    expect(currentBillingPeriod(new Date(2026, 0, 5))).toBe('2026-01'); // январь, ведущий ноль
    expect(currentBillingPeriod(new Date(2026, 11, 31))).toBe('2026-12');
  });
});

describe('formatBillingPeriod', () => {
  it('человекочитаемый месяц и год', () => {
    expect(formatBillingPeriod('2026-01')).toBe('январь 2026');
    expect(formatBillingPeriod('2026-12')).toBe('декабрь 2026');
  });
  it('некорректный период возвращает как есть', () => {
    expect(formatBillingPeriod('мусор')).toBe('мусор');
  });
});

describe('invoiceNeedsPayment', () => {
  it('issued и overdue требуют оплаты; paid и cancelled — нет', () => {
    expect(invoiceNeedsPayment({ effective_status: 'issued' })).toBe(true);
    expect(invoiceNeedsPayment({ effective_status: 'overdue' })).toBe(true);
    expect(invoiceNeedsPayment({ effective_status: 'paid' })).toBe(false);
    expect(invoiceNeedsPayment({ effective_status: 'cancelled' })).toBe(false);
  });
});

describe('реквизиты получателя', () => {
  it('плейсхолдер помечен как ненастроенный', () => {
    expect(isBillingReceiverConfigured(BILLING_RECEIVER_PLACEHOLDER)).toBe(false);
  });
  it('getBillingReceiver не падает без env и даёт плейсхолдер', () => {
    const receiver = getBillingReceiver();
    // В CI env не задан — плейсхолдер; если задан — реальные значения.
    if (process.env.NEXT_PUBLIC_BILLING_RECEIVER_NAME) {
      expect(isBillingReceiverConfigured(receiver)).toBe(true);
    } else {
      expect(receiver).toEqual(BILLING_RECEIVER_PLACEHOLDER);
    }
  });
});

describe('formatRubles', () => {
  it('разделяет тысячи и ставит ₽ (разделитель — от локали ICU)', () => {
    expect(formatRubles(100)).toBe('100 ₽');
    const formatted = formatRubles(3000);
    expect(formatted).toContain('000');
    expect(formatted).toContain('₽');
  });
});
