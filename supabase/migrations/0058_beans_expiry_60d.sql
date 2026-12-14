-- =========================================================
-- 0058_beans_expiry_60d.sql — сгорание зёрен: 60 дней от последнего начисления
-- =========================================================
-- Правило владельца (заменяет read-time формулы 0040):
--   * срок жизни зёрен — 60 дней (было 90);
--   * таймер ведут ТОЛЬКО положительные дельты public.beans_ledger пары
--     (guest_id, shop_id) — кэшбэк с чека, приветственные 300, ручное
--     начисление владельцем; списание (delta < 0) таймер не продлевает;
--   * разрыв цепочки — пауза > 60 дней между соседними начислениями:
--     всё, что было до последнего разрыва, сгорает навсегда (новое начисление
--     НЕ воскрешает старый баланс); если с последнего начисления прошло
--     > 60 дней — живых зёрен нет (0);
--   * живая сумма — все дельты (включая списания) от начала текущей цепочки.
--
-- Read-time: beans_ledger физически не меняется, cron нет, DDL нет.
-- Карта-депозит и скользящий ранг (30 дней) не затрагиваются.
-- Идемпотентна: только CREATE OR REPLACE двух функций с прежними сигнатурами
-- (uuid, text), volatility stable и language sql; гранты 0040 сохраняются.
-- Применение: workflow db-migrate (ручной запуск владельцем) — см. CLAUDE.md.
-- =========================================================

-- Живые зёрна: сумма дельт текущей цепочки начислений, пока с последнего
-- начисления прошло не более 60 дней; иначе 0.
create or replace function public.loyalty_beans_alive(p_guest_id uuid, p_shop_id text)
returns integer
language sql
stable
as $$
  with accruals as (
    select
      bl.created_at,
      bl.created_at - lag(bl.created_at) over (order by bl.created_at) as gap
    from public.beans_ledger bl
    where bl.guest_id = p_guest_id
      and bl.shop_id = p_shop_id
      and bl.delta > 0
  ),
  chain as (
    select
      max(created_at) filter (where gap > interval '60 days') as last_break_at,
      max(created_at) as last_accrual_at
    from accruals
  )
  select case
    when c.last_accrual_at is null or now() - c.last_accrual_at > interval '60 days' then 0
    else coalesce((
      select sum(bl.delta)
      from public.beans_ledger bl
      where bl.guest_id = p_guest_id
        and bl.shop_id = p_shop_id
        and (c.last_break_at is null or bl.created_at >= c.last_break_at)
    ), 0)::integer
  end
  from chain c;
$$;

-- Момент сгорания текущего баланса: последнее начисление + 60 дней
-- (если начислений не было — null; если срок вышел — дата в прошлом).
create or replace function public.loyalty_beans_expire_at(p_guest_id uuid, p_shop_id text)
returns timestamptz
language sql
stable
as $$
  select max(bl.created_at) + interval '60 days'
  from public.beans_ledger bl
  where bl.guest_id = p_guest_id
    and bl.shop_id = p_shop_id
    and bl.delta > 0;
$$;
