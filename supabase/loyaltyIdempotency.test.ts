import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Офлайн-контракт миграции 0056_loyalty_idempotency.sql (п.7 «Копилки №1»):
// частичные уникальные индексы по idempotency_key, обратно-совместимые
// сигнатуры (p_idempotency_key uuid default null), ранний возврат результата
// первой операции без повторной записи, обработка гонки unique_violation,
// идемпотентные DDL-формы и гранты только authenticated. Живой прогон на
// Postgres 16 (чистая база + повтор) — supabase/tests/loyaltyIdempotency/
// (job loyalty-idempotency в migration-test.yml).
const FILE = path.resolve(__dirname, 'migrations', '0056_loyalty_idempotency.sql');
const raw = fs.readFileSync(FILE, 'utf8');
const sql = () => raw.replace(/--.*$/gm, '').replace(/\s+/g, ' ').toLowerCase();

function functionBody(name: string): string {
  const text = sql();
  const start = text.indexOf(`function public.${name}(`);
  expect(start, `function ${name} exists`).toBeGreaterThanOrEqual(0);
  const tail = text.slice(start);
  const end = tail.indexOf('$$;');
  expect(end, `function ${name} closed`).toBeGreaterThan(0);
  return tail.slice(0, end);
}

describe('0056_loyalty_idempotency — серверная защита от дублей', () => {
  it('существует и использует только идемпотентные DDL-формы', () => {
    const text = sql();
    expect(text).toContain('alter table public.loyalty_consumptions add column if not exists idempotency_key uuid');
    expect(text).toContain('alter table public.deposit_card_ledger add column if not exists idempotency_key uuid');
    expect(text).toContain('create unique index if not exists loyalty_consumptions_idempotency_uidx');
    expect(text).toContain('create unique index if not exists deposit_card_ledger_idempotency_uidx');
    expect(text).toMatch(/on public\.loyalty_consumptions \(idempotency_key\) where idempotency_key is not null/);
    expect(text).toMatch(/on public\.deposit_card_ledger \(idempotency_key\) where idempotency_key is not null/);
    expect(text).toContain('drop function if exists public.loyalty_consume(uuid, text, numeric, integer, numeric)');
    expect(text).toContain('drop function if exists public.loyalty_purchase_card(uuid, text, numeric)');
    expect(text).toContain('create or replace function public.loyalty_consume(');
    expect(text).toContain('create or replace function public.loyalty_purchase_card(');
  });

  it('ключ опционален (default null) — старый клиент без ключа не ломается', () => {
    expect(functionBody('loyalty_consume')).toContain('p_idempotency_key uuid default null');
    expect(functionBody('loyalty_purchase_card')).toContain('p_idempotency_key uuid default null');
  });

  it('loyalty_consume: повтор с тем же ключом возвращает исходный чек без повторного списания', () => {
    const body = functionBody('loyalty_consume');
    expect(body).toMatch(/where idempotency_key = p_idempotency_key; if found then/);
    expect(body).toContain("'duplicate', true");
    expect(body).toContain("'duplicate', false");
    expect(body).toContain('v_consumption.guest_id <> p_guest_id or v_consumption.shop_id <> p_shop_id');
    expect(body).toContain('when unique_violation then');
    // Бизнес-правила 0046 сохранены (кэшбэк на денежную часть, clamp 50%, welcome 300).
    expect(body).toContain('v_money := p_gross_amount - v_beans');
    expect(body).toContain('least(coalesce(p_beans_redeem, 0), floor(p_gross_amount / 2)::integer)');
    expect(body).toContain('v_welcome := 300');
    expect(body).toContain('beans_earned, welcome_granted, idempotency_key');
  });

  it('loyalty_purchase_card: повтор topup с тем же ключом не увеличивает баланс повторно и возвращает фактическую сумму', () => {
    const body = functionBody('loyalty_purchase_card');
    expect(body).toContain('where l.idempotency_key = p_idempotency_key');
    expect(body).toContain("'duplicate', true");
    expect(body).toContain("'topup_amount', v_topup_amount");
    expect(body).toContain('select c.id, l.delta into v_card_id, v_topup_amount');
    expect(body).not.toMatch(/select c\.\*, l\.delta into/);
    expect(body).toContain('when unique_violation then');
    expect(body).not.toMatch(/beans_ledger|loyalty_consumptions|guest_shop_statuses/);
  });

  it('execute закрыт для anon/public и выдан только authenticated', () => {
    const text = sql();
    for (const sig of [
      'public.loyalty_consume(uuid, text, numeric, integer, numeric, uuid)',
      'public.loyalty_purchase_card(uuid, text, numeric, uuid)',
    ]) {
      expect(text).toContain(`revoke execute on function ${sig} from anon, public;`);
      expect(text).toContain(`grant execute on function ${sig} to authenticated;`);
    }
    expect(text).not.toMatch(/grant execute[^;]*to anon/);
  });
});
