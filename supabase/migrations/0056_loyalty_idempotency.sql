-- =========================================================
-- Идемпотентность операций лояльности (п.7 «Копилки №1»)
--
-- Зачем: до 0056 ни loyalty_consume (0046), ни loyalty_purchase_card (0040)
-- не имели ключа идемпотентности. Двойной тап, повторная отправка формы или
-- retry на нестабильной сети создавали ВТОРОЙ чек (двойное списание зёрен/
-- карты и двойной кэшбэк) или второе пополнение карты.
--
-- Что меняется:
--   * loyalty_consumptions.idempotency_key uuid + частичный UNIQUE-индекс
--     (WHERE idempotency_key IS NOT NULL — существующие строки с NULL не
--     затрагиваются, бэкфилл не нужен).
--   * deposit_card_ledger.idempotency_key uuid + частичный UNIQUE-индекс
--     для пополнений карты (topup).
--   * loyalty_consume(..., p_idempotency_key uuid default null) и
--     loyalty_purchase_card(..., p_idempotency_key uuid default null):
--     повтор с тем же ключом возвращает результат ПЕРВОЙ операции
--     ('duplicate', true), не меняя балансы, ранг и журналы. Параллельная
--     гонка двух запросов с одним ключом ловится unique_violation — второй
--     запрос откатывает свою вставку и возвращает уже записанную первую.
--   * Старые вызовы без p_idempotency_key (default null) продолжают работать
--     (обратная совместимость на время выкатки клиента).
--
-- Идемпотентность самой миграции: add column if not exists / create unique
-- index if not exists / drop старой сигнатуры if exists + create or replace
-- новой (return type jsonb не меняется) / revoke + grant (no-op при повторе).
-- Повторный прогон на чистой (0040+0046) и на уже мигрированной базе безопасен.
--
-- Применение: ТОЛЬКО штатный workflow db-migrate (вручную, владельцем).
-- =========================================================

alter table public.loyalty_consumptions
  add column if not exists idempotency_key uuid;

create unique index if not exists loyalty_consumptions_idempotency_uidx
  on public.loyalty_consumptions (idempotency_key)
  where idempotency_key is not null;

alter table public.deposit_card_ledger
  add column if not exists idempotency_key uuid;

create unique index if not exists deposit_card_ledger_idempotency_uidx
  on public.deposit_card_ledger (idempotency_key)
  where idempotency_key is not null;

-- Покупка/пополнение карты-депозита с ключом идемпотентности.
-- Как и в 0040: не трогает ранг, зёрна и чеки.
drop function if exists public.loyalty_purchase_card(uuid, text, numeric);

create or replace function public.loyalty_purchase_card(
  p_guest_id uuid,
  p_shop_id text,
  p_amount numeric,
  p_idempotency_key uuid default null
)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_card public.deposit_cards;
  v_card_id uuid;
  v_topup_amount numeric;
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role in ('barista', 'cafe_admin')
      and p.cafe_id = p_shop_id
  ) then
    raise exception 'Not authorized to sell a card for this shop';
  end if;

  if p_amount <= 0 then
    raise exception 'Amount must be positive';
  end if;

  if p_idempotency_key is not null then
    select c.id, l.delta into v_card_id, v_topup_amount
    from public.deposit_card_ledger l
    join public.deposit_cards c on c.id = l.card_id
    where l.idempotency_key = p_idempotency_key
      and c.guest_id = p_guest_id
      and c.shop_id = p_shop_id
    limit 1;
    if found then
      select * into v_card from public.deposit_cards where id = v_card_id;
      return jsonb_build_object(
        'card', to_jsonb(v_card),
        'topup_amount', v_topup_amount,
        'duplicate', true
      );
    end if;
  end if;

  begin
    insert into public.deposit_cards (guest_id, shop_id, balance)
    values (p_guest_id, p_shop_id, p_amount)
    on conflict (guest_id, shop_id)
      do update set balance = public.deposit_cards.balance + excluded.balance,
                    updated_at = now()
    returning * into v_card;

    insert into public.deposit_card_ledger (card_id, delta, reason, idempotency_key)
    values (v_card.id, p_amount, 'topup', p_idempotency_key);
    v_topup_amount := p_amount;
  exception
    when unique_violation then
      if p_idempotency_key is null then
        raise;
      end if;
      select c.id, l.delta into v_card_id, v_topup_amount
      from public.deposit_card_ledger l
      join public.deposit_cards c on c.id = l.card_id
      where l.idempotency_key = p_idempotency_key
        and c.guest_id = p_guest_id
        and c.shop_id = p_shop_id
      limit 1;
      if not found then
        raise;
      end if;
      select * into v_card from public.deposit_cards where id = v_card_id;
      return jsonb_build_object(
        'card', to_jsonb(v_card),
        'topup_amount', v_topup_amount,
        'duplicate', true
      );
  end;

  return jsonb_build_object(
    'card', to_jsonb(v_card),
    'topup_amount', v_topup_amount,
    'duplicate', false
  );
end;
$$;

-- Потребление (чек) с ключом идемпотентности. Все правила 0046 сохранены:
-- clamp зёрен к 50% чека и живому балансу, clamp карты к балансу карты,
-- welcome 300 однократно, кэшбэк с денежной части (gross − зёрна),
-- прогресс ранга по полному gross, мгновенное повышение кэшем.
drop function if exists public.loyalty_consume(uuid, text, numeric, integer, numeric);

create or replace function public.loyalty_consume(
  p_guest_id uuid,
  p_shop_id text,
  p_gross_amount numeric,
  p_beans_redeem integer default 0,
  p_card_pay numeric default 0,
  p_idempotency_key uuid default null
)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_status public.guest_shop_statuses;
  v_rank public.shop_ranks;
  v_card public.deposit_cards;
  v_consumption public.loyalty_consumptions;
  v_spend_before numeric;
  v_beans integer;
  v_alive integer;
  v_card_pay numeric;
  v_cash numeric;
  v_money numeric;
  v_earned integer;
  v_welcome integer;
  v_new_rank_id uuid;
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role in ('barista', 'cafe_admin')
      and p.cafe_id = p_shop_id
  ) then
    raise exception 'Not authorized to consume for this shop';
  end if;

  if not exists (select 1 from public.profiles where id = p_guest_id and role = 'enthusiast') then
    raise exception 'Guest profile not found';
  end if;

  if p_gross_amount <= 0 then
    raise exception 'Gross amount must be positive';
  end if;

  if p_idempotency_key is not null then
    select * into v_consumption
    from public.loyalty_consumptions
    where idempotency_key = p_idempotency_key;
    if found then
      if v_consumption.guest_id <> p_guest_id or v_consumption.shop_id <> p_shop_id then
        raise exception 'Idempotency key already used for another guest or shop';
      end if;
      return jsonb_build_object(
        'consumption', to_jsonb(v_consumption),
        'card', (select to_jsonb(c) from public.deposit_cards c where c.guest_id = p_guest_id and c.shop_id = p_shop_id),
        'rank', (select to_jsonb(r) from public.shop_ranks r where r.id = v_consumption.rank_id),
        'beans_balance_after', public.loyalty_beans_alive(p_guest_id, p_shop_id),
        'beans_expire_at', public.loyalty_beans_expire_at(p_guest_id, p_shop_id),
        'duplicate', true
      );
    end if;
  end if;

  begin
    -- Ранг на момент чека: effective-ранг ДО этого чека (орден «навсегда» или
    -- скользящий по тратам) — чек не кэшбэкает сам себя новым рангом.
    select * into v_rank
    from public.shop_ranks
    where id = public.loyalty_effective_rank_id(p_guest_id, p_shop_id);

    -- Приветственные зёрна: только если потреблений ещё не было.
    v_welcome := 0;
    if not exists (
      select 1 from public.loyalty_consumptions
      where guest_id = p_guest_id and shop_id = p_shop_id
    ) then
      v_welcome := 300;
    end if;

    -- Зёрна: половина чека — потолок, живой баланс — вторая граница.
    v_beans := greatest(0, least(coalesce(p_beans_redeem, 0), floor(p_gross_amount / 2)::integer));
    v_alive := public.loyalty_beans_alive(p_guest_id, p_shop_id);
    if v_beans > v_alive then
      v_beans := v_alive;
    end if;

    -- Карта: clamp к балансу карты и к остатку чека после зёрен.
    v_card_pay := greatest(0, least(coalesce(p_card_pay, 0), p_gross_amount - v_beans));
    if v_card_pay > 0 then
      select * into v_card from public.deposit_cards
      where guest_id = p_guest_id and shop_id = p_shop_id
      for update;
      if not found then
        raise exception 'Deposit card not found for this guest at this shop';
      end if;
      if v_card.balance < v_card_pay then
        v_card_pay := v_card.balance;
      end if;
    end if;

    v_cash := p_gross_amount - v_beans - v_card_pay;
    -- Кэшбэк (0046): база — денежная часть чека. Зёрнами оплаченная часть
    -- кэшбэк не приносит; карта и наличные — деньги, идут в базу целиком.
    v_money := p_gross_amount - v_beans;
    v_earned := round(v_money * coalesce(v_rank.beans_percent, 0) / 100.0)::integer;

    insert into public.loyalty_consumptions (
      guest_id, shop_id, barista_id, rank_id,
      gross_amount, beans_redeemed, card_amount, cash_amount,
      beans_earned, welcome_granted, idempotency_key
    ) values (
      p_guest_id, p_shop_id, auth.uid(), v_rank.id,
      p_gross_amount, v_beans, v_card_pay, v_cash,
      v_earned, v_welcome, p_idempotency_key
    ) returning * into v_consumption;

    if v_welcome > 0 then
      insert into public.beans_ledger (guest_id, shop_id, delta, reason, consumption_id)
      values (p_guest_id, p_shop_id, v_welcome, 'welcome', v_consumption.id);
    end if;
    if v_earned > 0 then
      insert into public.beans_ledger (guest_id, shop_id, delta, reason, consumption_id)
      values (p_guest_id, p_shop_id, v_earned, 'earn', v_consumption.id);
    end if;
    if v_beans > 0 then
      insert into public.beans_ledger (guest_id, shop_id, delta, reason, consumption_id)
      values (p_guest_id, p_shop_id, -v_beans, 'redeem', v_consumption.id);
    end if;

    if v_card_pay > 0 then
      update public.deposit_cards
      set balance = v_card.balance - v_card_pay, updated_at = now()
      where id = v_card.id;
      insert into public.deposit_card_ledger (card_id, delta, reason, consumption_id)
      values (v_card.id, -v_card_pay, 'spend', v_consumption.id);
    end if;

    -- Мгновенное повышение: кэш ранга = ранг по тратам ВКЛЮЧАЯ этот чек;
    -- заодно точка отсчёта таймера зёрен. Орден «навсегда» кэш не сдвигает.
    v_spend_before := public.loyalty_spend_30d(p_guest_id, p_shop_id);
    select orden_rank_id, orden_pinned into v_status.orden_rank_id, v_status.orden_pinned
    from public.guest_shop_statuses
    where guest_id = p_guest_id and shop_id = p_shop_id;

    if v_status.orden_rank_id is not null and coalesce(v_status.orden_pinned, false) then
      v_new_rank_id := v_status.orden_rank_id;
    else
      v_new_rank_id := public.loyalty_rank_for_spend(p_shop_id, 'hall', v_spend_before);
    end if;

    insert into public.guest_shop_statuses (guest_id, shop_id, current_rank_id, last_purchase_at)
    values (p_guest_id, p_shop_id, v_new_rank_id, now())
    on conflict (guest_id, shop_id)
      do update set current_rank_id = excluded.current_rank_id,
                    last_purchase_at = excluded.last_purchase_at,
                    updated_at = now();
  exception
    when unique_violation then
      if p_idempotency_key is null then
        raise;
      end if;
      select * into v_consumption
      from public.loyalty_consumptions
      where idempotency_key = p_idempotency_key;
      if not found then
        raise;
      end if;
      if v_consumption.guest_id <> p_guest_id or v_consumption.shop_id <> p_shop_id then
        raise exception 'Idempotency key already used for another guest or shop';
      end if;
      return jsonb_build_object(
        'consumption', to_jsonb(v_consumption),
        'card', (select to_jsonb(c) from public.deposit_cards c where c.guest_id = p_guest_id and c.shop_id = p_shop_id),
        'rank', (select to_jsonb(r) from public.shop_ranks r where r.id = v_consumption.rank_id),
        'beans_balance_after', public.loyalty_beans_alive(p_guest_id, p_shop_id),
        'beans_expire_at', public.loyalty_beans_expire_at(p_guest_id, p_shop_id),
        'duplicate', true
      );
  end;

  return jsonb_build_object(
    'consumption', to_jsonb(v_consumption),
    'card', to_jsonb(v_card),
    'rank', to_jsonb(v_rank),
    'beans_balance_after', public.loyalty_beans_alive(p_guest_id, p_shop_id),
    'beans_expire_at', public.loyalty_beans_expire_at(p_guest_id, p_shop_id),
    'duplicate', false
  );
end;
$$;

revoke execute on function public.loyalty_purchase_card(uuid, text, numeric, uuid) from anon, public;
revoke execute on function public.loyalty_consume(uuid, text, numeric, integer, numeric, uuid) from anon, public;
grant execute on function public.loyalty_purchase_card(uuid, text, numeric, uuid) to authenticated;
grant execute on function public.loyalty_consume(uuid, text, numeric, integer, numeric, uuid) to authenticated;
