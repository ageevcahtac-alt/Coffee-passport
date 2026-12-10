-- Проверка идемпотентности самой миграции 0056: workflow накатил её ПОВТОРНО
-- после снапшота public._idem_before_reapply. Данные не изменились, индексы
-- на месте, повтор операции по-прежнему возвращает duplicate=true.

\echo '== идемпотентность 0056: повторный накат не меняет данные и схему =='
do $$
declare
  v_changed integer;
  v_barista uuid;
  v_guest uuid;
  v_key uuid;
  v_r jsonb;
  v_balance integer;
begin
  select count(*) into v_changed
  from public.loyalty_consumptions c
  full join public._idem_before_reapply b
    on b.id = c.id and b.beans_earned is not distinct from c.beans_earned
    and b.beans_redeemed is not distinct from c.beans_redeemed
    and b.idempotency_key is not distinct from c.idempotency_key
  where c.id is null or b.id is null;
  if v_changed <> 0 then
    raise exception 'повторный накат 0056 изменил loyalty_consumptions: % строк', v_changed;
  end if;

  if (select count(*) from pg_indexes where schemaname = 'public'
      and indexname in ('loyalty_consumptions_idempotency_uidx', 'deposit_card_ledger_idempotency_uidx')) <> 2 then
    raise exception 'уникальные индексы идемпотентности не на месте после повтора';
  end if;

  select id into v_barista from auth.users where email = 'idem-barista@example.com';
  select id into v_guest from auth.users where email = 'idem-guest@example.com';
  select idempotency_key into v_key from public.loyalty_consumptions
  where guest_id = v_guest and idempotency_key is not null limit 1;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_barista)::text, true);

  v_r := public.loyalty_consume(v_guest, 'shop-xo-vsevolozhsk', 400, 200, 0, v_key);
  if not (v_r ->> 'duplicate')::boolean then
    raise exception 'после повторного наката 0056 дедупликация перестала работать: %', v_r;
  end if;
  select public.loyalty_beans_alive(v_guest, 'shop-xo-vsevolozhsk') into v_balance;
  if v_balance <> 124 then
    raise exception 'баланс после повторного наката изменился: %', v_balance;
  end if;
end $$;

\echo '0056 IDEMPOTENCY PASSED'
