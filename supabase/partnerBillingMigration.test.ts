import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BILLING_FIRST_MONTH_PRICE_RUBLES, BILLING_GRACE_DAYS, BILLING_PRICE_RUBLES } from '../lib/types/billing';

// Офлайн-семантика миграции 0054_partner_billing.sql: структура таблицы
// счетов, частичный unique индекс активного счёта на период, RLS (партнёр
// read-only свои / admin всё / записи только RPC), view просрочки
// (security_invoker — иначе view владельца postgres читал бы всё для всех),
// RPC выставления/оплаты/отмены, сид is_own для XO. Поведение (первый счёт
// 100 ₽, второй 3000 ₽, is_own без счетов, идемпотентность, issued →
// overdue по дате) покрыто интеграционным прогоном
// supabase/tests/partnerBilling (workflow migration-test).
//
// Цены и льготный срок — SQL-константы этой миграции; единственное место
// расчёта на стороне БД. Зеркало в lib/types/billing.ts: этот тест следит,
// чтобы числа в обоих местах совпадали (расхождение = красный тест).

const FILE = path.resolve(__dirname, 'migrations', '0054_partner_billing.sql');
const sql = () => fs.readFileSync(FILE, 'utf8').replace(/--.*$/gm, '').replace(/\s+/g, ' ').toLowerCase();

describe('0054_partner_billing', () => {
  it('exists', () => {
    expect(fs.existsSync(FILE)).toBe(true);
  });

  it('creates the table with the owner’s shape: kinds, period, amount, statuses', () => {
    const text = sql();
    expect(text).toMatch(/create table if not exists public\.partner_invoices \(/);
    expect(text).toMatch(/partner_kind text not null check \(partner_kind in \('cafe', 'roastery'\)\)/);
    expect(text).toMatch(/period text not null check \(period ~ '\^\[0-9\]\{4\}-\(0\[1-9\]\|1\[0-2\]\)\$'\)/);
    expect(text).toMatch(/amount_rubles integer not null check \(amount_rubles > 0\)/);
    expect(text).toMatch(/status text not null default 'issued'/);
    expect(text).toMatch(/check \(status in \('issued', 'paid', 'overdue', 'cancelled'\)\)/);
    expect(text).toMatch(/issued_at timestamptz not null default now\(\)/);
    expect(text).toMatch(/paid_at timestamptz/);
    expect(text).toMatch(/paid_marked_by uuid references auth\.users\(id\)/);
  });

  it('enforces one ACTIVE invoice per partner+period via a partial unique index', () => {
    const text = sql();
    expect(text).toMatch(
      /create unique index if not exists partner_invoices_active_period_uidx on public\.partner_invoices \(partner_kind, partner_ref, period\) where status <> 'cancelled'/
    );
  });

  it('keeps table writes RPC-only: revokes and no write policies', () => {
    const text = sql();
    expect(text).toMatch(/revoke insert, update, delete on public\.partner_invoices from anon, authenticated/);
    expect(text).toMatch(/grant select on public\.partner_invoices to authenticated/);
    expect(text).toMatch(/create policy "partner staff read own partner invoices"[^;]*for select/);
    expect(text).toMatch(/create policy "admin read all partner invoices"[^;]*for select/);
    expect(text).not.toMatch(/create policy[^;]*for insert/);
    expect(text).not.toMatch(/create policy[^;]*for update/);
    expect(text).not.toMatch(/create policy[^;]*for delete/);
  });

  it('computes overdue at read time in a security_invoker view', () => {
    const text = sql();
    expect(text).toMatch(/create or replace view public\.partner_invoices_status_view with \(security_invoker = on\) as/);
    expect(text).toMatch(/then 'overdue' else i\.status end as effective_status/);
    // Просрочка не пишется в таблицу: в телах RPC нет UPDATE статуса в overdue.
    expect(text).not.toMatch(/set status = 'overdue'/);
  });

  it('exposes the four security definer RPCs to anon+authenticated (admin check inside)', () => {
    const text = sql();
    for (const fn of ['invoice_issue', 'invoice_issue_all', 'invoice_mark_paid', 'invoice_cancel']) {
      expect(text).toMatch(new RegExp(`create or replace function public\\.${fn}\\(`));
      expect(text).toMatch(/security definer set search_path = public/);
    }
    expect(text).toMatch(/grant execute on function public\.invoice_issue\(text, text, text\) to anon, authenticated/);
    expect(text).toMatch(/grant execute on function public\.invoice_issue_all\(text\) to anon, authenticated/);
    expect(text).toMatch(/grant execute on function public\.invoice_mark_paid\(uuid, text\) to anon, authenticated/);
    expect(text).toMatch(/grant execute on function public\.invoice_cancel\(uuid, text\) to anon, authenticated/);
  });

  it('SQL price/grace literals stay in sync with lib/types/billing.ts', () => {
    const text = sql();
    // Каждая из двух выставляющих RPC держит обе ветки цены (первый/последующие).
    const firstCount = (text.match(new RegExp(`v_price := ${BILLING_FIRST_MONTH_PRICE_RUBLES};`, 'g')) ?? []).length;
    const baseCount = (text.match(new RegExp(`v_price := ${BILLING_PRICE_RUBLES};`, 'g')) ?? []).length;
    expect(firstCount).toBeGreaterThanOrEqual(2);
    expect(baseCount).toBeGreaterThanOrEqual(2);
    // Льготный срок — в view просрочки.
    expect(text).toContain(`interval '${BILLING_GRACE_DAYS} days'`);
  });

  it('seeds XO COFFEE Всеволожск as an own point (idempotent)', () => {
    const text = sql();
    expect(text).toMatch(/'cafe', 'shop-xo-vsevolozhsk', true/);
    expect(text).toMatch(/on conflict \(partner_kind, partner_ref\) do update set is_own = true/);
  });
});
