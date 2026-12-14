import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 0058 — сгорание зёрен 60 дней от последнего начисления (цепочка положительных
// дельт beans_ledger, read-time без cron и без записи). Offline CI не поднимает
// Postgres — тест реплеит текст миграции и закрепляет сигнатуры, отсутствие
// DDL/DML/грантов и синхронность дублей функций в harness 0056; живой прогон
// сценариев (а)–(д) на Postgres 16 — supabase/tests/beansExpiry60d/
// (job beans-expiry-60d в migration-test.yml).
const MIGRATION_FILE = path.resolve(__dirname, 'migrations', '0058_beans_expiry_60d.sql');
const IDEM_HARNESS_FILE = path.resolve(__dirname, 'tests', 'loyaltyIdempotency', 'harness.sql');
const ASSERT_FILE = path.resolve(__dirname, 'tests', 'beansExpiry60d', 'assert.sql');

const normalize = (text: string) => text.replace(/--.*$/gm, '').replace(/\s+/g, ' ').toLowerCase();
const raw = fs.readFileSync(MIGRATION_FILE, 'utf8');
const sql = () => normalize(raw);

function functionBody(name: string, source: string = sql()): string {
  const start = source.indexOf(`function public.${name}(`);
  expect(start, `function ${name} exists`).toBeGreaterThanOrEqual(0);
  const tail = source.slice(start);
  const end = tail.indexOf('$$;');
  expect(end, `function ${name} closed`).toBeGreaterThan(0);
  return tail.slice(0, end);
}

describe('0058_beans_expiry_60d — только замена read-time функций', () => {
  it('содержит ровно две функции с прежними сигнатурами, language sql и stable', () => {
    const text = sql();
    expect(text.match(/create or replace function/g)).toHaveLength(2);
    expect(text).not.toMatch(/\b(create table|alter table|drop |create index|grant |revoke |insert into|update |delete from|security definer|pg_cron|cron\.schedule)\b/);

    const alive = functionBody('loyalty_beans_alive');
    expect(alive).toContain('(p_guest_id uuid, p_shop_id text) returns integer language sql stable');

    const expire = functionBody('loyalty_beans_expire_at');
    expect(expire).toContain('(p_guest_id uuid, p_shop_id text) returns timestamptz language sql stable');
  });

  it('живой баланс: цепочка положительных дельт, разрыв > 60 дней, тишина > 60 дней → 0', () => {
    const body = functionBody('loyalty_beans_alive');
    expect(body).toContain('bl.delta > 0');
    expect(body).toMatch(/lag\(bl\.created_at\) over \(order by bl\.created_at\)/);
    expect(body).toMatch(/max\(created_at\) filter \(where gap > interval '60 days'\) as last_break_at/);
    expect(body).toMatch(/max\(created_at\) as last_accrual_at/);
    expect(body).toMatch(/when c\.last_accrual_at is null or now\(\) - c\.last_accrual_at > interval '60 days' then 0/);
    expect(body).toMatch(/c\.last_break_at is null or bl\.created_at >= c\.last_break_at/);
    expect(body).toMatch(/coalesce\(\( select sum\(bl\.delta\) from public\.beans_ledger bl[\s\S]*\), 0\)::integer/);
    expect(body).not.toContain(`interval '90 days'`);
  });

  it('expire_at = последнее положительное начисление + 60 дней, без привязки к чекам', () => {
    const body = functionBody('loyalty_beans_expire_at');
    expect(body).toContain(`select max(bl.created_at) + interval '60 days'`);
    expect(body).toContain('from public.beans_ledger bl');
    expect(body).toContain('bl.delta > 0');
    expect(body).not.toContain('loyalty_consumptions');
    expect(body).not.toContain(`interval '90 days'`);
  });

  it('не трогает ранги, карту-депозит, welcome 300 и прочие таблицы', () => {
    const text = sql();
    expect(text).not.toMatch(/loyalty_consumptions|deposit_card|subscriptions|guest_shop_statuses|shop_ranks|interval '30 days'|300/);
  });

  it('дубли функций в harness 0056 синхронизированы с 0058', () => {
    const harness = normalize(fs.readFileSync(IDEM_HARNESS_FILE, 'utf8'));
    expect(harness).not.toContain(`interval '90 days'`);
    for (const fn of ['loyalty_beans_alive', 'loyalty_beans_expire_at']) {
      const expected = functionBody(fn).replace(/\s+/g, '');
      const actual = functionBody(fn, harness).replace(/\s+/g, '');
      expect(actual).toBe(expected);
    }
  });

  it('SQL-харнесс покрывает все обязательные сценарии (а)–(д)', () => {
    const assertSql = fs.readFileSync(ASSERT_FILE, 'utf8');
    for (const marker of ['== (а)', '== (б)', '== (в)', '== (г)', '== (д)', '0058 ASSERT PASSED']) {
      expect(assertSql).toContain(marker);
    }
  });
});
