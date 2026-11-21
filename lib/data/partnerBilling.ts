'use client';

import type { PartnerInvoiceStatusViewRow, PartnerProfileKindDb } from '@/lib/types/database';
import { getBrowserSupabaseClient } from '@/lib/supabase/browserClient';

// Биллинг партнёров (0054) — клиентский слой поверх view и RPC. Чтения
// возвращают { rows, error } — сбой честно уходит в error, чтобы интерфейс
// не выдавал его за «счетов нет»; записи возвращают { ok, error? } с текстом
// ошибки RPC как есть (пакет №5: честные ошибки, никаких молчаливых фейлов).

export type InvoiceActionResult = { ok: true } | { ok: false; error: string };

function rpcResult(payload: unknown, fallback: string): InvoiceActionResult {
  if (payload && typeof payload === 'object' && typeof (payload as Record<string, unknown>).ok === 'boolean') {
    if ((payload as Record<string, unknown>).ok) return { ok: true };
    const message = (payload as Record<string, unknown>).error;
    return { ok: false, error: typeof message === 'string' && message ? message : fallback };
  }
  return { ok: false, error: fallback };
}

// Счета одного партнёра (партнёр — RLS отдаёт только свои; админ — любые).
// Строки view: effective_status уже посчитан на стороне БД (единственная
// реализация перехода issued → overdue). Ошибка чтения — в error, чтобы
// интерфейс не выдавал сбой за «счетов нет».
export type FetchInvoicesResult = { rows: PartnerInvoiceStatusViewRow[]; error: string | null };

export async function fetchPartnerInvoices(
  kind: PartnerProfileKindDb,
  partnerRef: string
): Promise<FetchInvoicesResult> {
  const { data, error } = await getBrowserSupabaseClient()
    .from('partner_invoices_status_view')
    .select('*')
    .eq('partner_kind', kind)
    .eq('partner_ref', partnerRef)
    .order('period', { ascending: false });
  if (error) return { rows: [], error: error.message };
  return { rows: Array.isArray(data) ? (data as PartnerInvoiceStatusViewRow[]) : [], error: null };
}

// Все счета — экран биллинга админа (RLS: admin видит всё). Ошибка → error.
export async function fetchAllPartnerInvoices(): Promise<FetchInvoicesResult> {
  const { data, error } = await getBrowserSupabaseClient()
    .from('partner_invoices_status_view')
    .select('*')
    .order('period', { ascending: false })
    .order('partner_ref', { ascending: true });
  if (error) return { rows: [], error: error.message };
  return { rows: Array.isArray(data) ? (data as PartnerInvoiceStatusViewRow[]) : [], error: null };
}

export async function issueInvoice(
  kind: PartnerProfileKindDb,
  partnerRef: string,
  period: string
): Promise<InvoiceActionResult> {
  const { data, error } = await getBrowserSupabaseClient().rpc('invoice_issue', {
    p_partner_kind: kind,
    p_partner_ref: partnerRef,
    p_period: period,
  });
  if (error) return { ok: false, error: error.message };
  return rpcResult(data, 'Не удалось выставить счёт.');
}

export type IssueAllResult =
  | { ok: true; issued: number; skippedExisting: number; skippedOwn: number }
  | { ok: false; error: string };

export async function issueInvoicesForAll(period: string): Promise<IssueAllResult> {
  const { data, error } = await getBrowserSupabaseClient().rpc('invoice_issue_all', { p_period: period });
  if (error) return { ok: false, error: error.message };
  if (data && typeof data === 'object' && typeof (data as Record<string, unknown>).ok === 'boolean') {
    const payload = data as Record<string, unknown>;
    if (payload.ok) {
      return {
        ok: true,
        issued: typeof payload.issued === 'number' ? payload.issued : 0,
        skippedExisting: typeof payload.skipped_existing === 'number' ? payload.skipped_existing : 0,
        skippedOwn: typeof payload.skipped_own === 'number' ? payload.skipped_own : 0,
      };
    }
    return { ok: false, error: typeof payload.error === 'string' && payload.error ? payload.error : 'Не удалось выставить счета.' };
  }
  return { ok: false, error: 'Не удалось выставить счета.' };
}

export async function markInvoicePaid(invoiceId: string, comment: string): Promise<InvoiceActionResult> {
  const { data, error } = await getBrowserSupabaseClient().rpc('invoice_mark_paid', {
    p_invoice_id: invoiceId,
    p_comment: comment || null,
  });
  if (error) return { ok: false, error: error.message };
  return rpcResult(data, 'Не удалось отметить оплату.');
}

export async function cancelInvoice(invoiceId: string, comment: string): Promise<InvoiceActionResult> {
  const { data, error } = await getBrowserSupabaseClient().rpc('invoice_cancel', {
    p_invoice_id: invoiceId,
    p_comment: comment || null,
  });
  if (error) return { ok: false, error: error.message };
  return rpcResult(data, 'Не удалось отменить счёт.');
}

// Подмножество «в работе» для бейджей и фильтра «только должники».
export function unpaidInvoices(rows: PartnerInvoiceStatusViewRow[]): PartnerInvoiceStatusViewRow[] {
  return rows.filter((row) => row.effective_status === 'issued' || row.effective_status === 'overdue');
}

// Самый свежий счёт партнёра (по периоду) — «текущий счёт» в кабинете.
export function latestInvoice(rows: PartnerInvoiceStatusViewRow[]): PartnerInvoiceStatusViewRow | null {
  return rows.length ? rows[0] : null;
}
