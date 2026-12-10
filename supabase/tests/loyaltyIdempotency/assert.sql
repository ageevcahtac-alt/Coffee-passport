-- Проверки 0056 после первого наката: повтор с тем же ключом идемпотентности
-- не списывает/не начисляет дважды, пополнение карты не удваивается, разные
-- ключи — разные операции, вызовы без ключа (старый клиент) работают.

\echo '== 0056: loyalty_consume с одним ключом не проводит чек дважды =='
do $$
declare
  v_barista uuid;
  v_guest uuid;
  v_key uuid := gen_random_uuid();
  v_r1 jsonb;
  v_r2 jsonb;
  v_count integer;
  v_balance integer;
begin
  select id into v_barista from auth.users where email = 'idem-barista@example.com';
  select id into v_guest from auth.users where email = 'idem-guest@example.com';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_barista)::text, true);

  -- Первый чек 1000 ₽: welcome 300 + кэшбэк 2% = 320 зёрен.
  v_r1 := public.loyalty_consume(v_guest, 'shop-xo-vsevolozhsk', 1000, 0, 0, v_key);
  if (v_r1 ->> 'duplicate')::boolean then
    raise exception 'первый вызов не должен быть duplicate: %', v_r1;
  end if;
  if (v_r1 ->> 'beans_balance_after')::integer <> 320 then
    raise exception 'после первого чека ожидалось 320 зёрен: %', v_r1;
  end if;

  -- Повтор с тем же ключом (даже с другой суммой в retry) — тот же чек, без записи.
  v_r2 := public.loyalty_consume(v_guest, 'shop-xo-vsevolozhsk', 1000, 0, 0, v_key);
  if not (v_r2 ->> 'duplicate')::boolean then
    raise exception 'повтор с тем же ключом обязан вернуть duplicate=true: %', v_r2;
  end if;
  if (v_r2 -> 'consumption' ->> 'id') <> (v_r1 -> 'consumption' ->> 'id') then
    raise exception 'повтор вернул другой чек: % vs %', v_r2, v_r1;
  end if;

  select count(*) into v_count from public.loyalty_consumptions where guest_id = v_guest;
  if v_count <> 1 then
    raise exception 'ожидался 1 чек, найдено %', v_count;
  end if;
  select public.loyalty_beans_alive(v_guest, 'shop-xo-vsevolozhsk') into v_balance;
  if v_balance <> 320 then
    raise exception 'баланс зёрен после повтора изменился: %', v_balance;
  end if;
end $$;

\echo '== 0056: списание зёрен с одним ключом не списывает дважды =='
do $$
declare
  v_barista uuid;
  v_guest uuid;
  v_key uuid := gen_random_uuid();
  v_r1 jsonb;
  v_r2 jsonb;
  v_balance integer;
begin
  select id into v_barista from auth.users where email = 'idem-barista@example.com';
  select id into v_guest from auth.users where email = 'idem-guest@example.com';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_barista)::text, true);

  -- Чек 400 ₽, списание 200 зёрен (50%), кэшбэк 2% × 200 = 4 → баланс 320−200+4 = 124.
  v_r1 := public.loyalty_consume(v_guest, 'shop-xo-vsevolozhsk', 400, 200, 0, v_key);
  v_r2 := public.loyalty_consume(v_guest, 'shop-xo-vsevolozhsk', 400, 200, 0, v_key);
  if not (v_r2 ->> 'duplicate')::boolean then
    raise exception 'повтор списания обязан вернуть duplicate=true: %', v_r2;
  end if;
  select public.loyalty_beans_alive(v_guest, 'shop-xo-vsevolozhsk') into v_balance;
  if v_balance <> 124 then
    raise exception 'баланс после повторного списания ожидался 124, получено %', v_balance;
  end if;
  if (select count(*) from public.loyalty_consumptions where guest_id = v_guest) <> 2 then
    raise exception 'должно быть ровно 2 чека';
  end if;
end $$;

\echo '== 0056: loyalty_purchase_card с одним ключом не пополняет карту дважды =='
do $$
declare
  v_barista uuid;
  v_guest uuid;
  v_key uuid := gen_random_uuid();
  v_r1 jsonb;
  v_r2 jsonb;
  v_balance numeric;
begin
  select id into v_barista from auth.users where email = 'idem-barista@example.com';
  select id into v_guest from auth.users where email = 'idem-guest@example.com';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_barista)::text, true);

  v_r1 := public.loyalty_purchase_card(v_guest, 'shop-xo-vsevolozhsk', 1000, v_key);
  v_r2 := public.loyalty_purchase_card(v_guest, 'shop-xo-vsevolozhsk', 1000, v_key);
  if (v_r1 ->> 'duplicate')::boolean or not (v_r2 ->> 'duplicate')::boolean then
    raise exception 'флаги duplicate неверны: % / %', v_r1, v_r2;
  end if;
  if (v_r2 ->> 'topup_amount')::numeric <> 1000 then
    raise exception 'duplicate обязан вернуть фактическую сумму первого пополнения 1000: %', v_r2;
  end if;
  select balance into v_balance from public.deposit_cards where guest_id = v_guest and shop_id = 'shop-xo-vsevolozhsk';
  if v_balance <> 1000 then
    raise exception 'баланс карты после повтора ожидался 1000, получено %', v_balance;
  end if;
  if (select count(*) from public.deposit_card_ledger l join public.deposit_cards c on c.id = l.card_id
      where c.guest_id = v_guest and l.reason = 'topup') <> 1 then
    raise exception 'должна быть ровно 1 строка topup';
  end if;

  -- Другой ключ — осознанное второе пополнение, проходит.
  perform public.loyalty_purchase_card(v_guest, 'shop-xo-vsevolozhsk', 1500, gen_random_uuid());
  select balance into v_balance from public.deposit_cards where guest_id = v_guest and shop_id = 'shop-xo-vsevolozhsk';
  if v_balance <> 2500 then
    raise exception 'второе пополнение с новым ключом не прошло: %', v_balance;
  end if;
end $$;

\echo '== 0056: ключ чужого гостя отклоняется, вызов без ключа (legacy) работает =='
do $$
declare
  v_barista uuid;
  v_guest uuid;
  v_other uuid;
  v_key uuid;
  v_failed boolean := false;
begin
  select id into v_barista from auth.users where email = 'idem-barista@example.com';
  select id into v_guest from auth.users where email = 'idem-guest@example.com';
  insert into auth.users (email) values ('idem-guest2@example.com') returning id into v_other;
  insert into public.profiles (id, role, email) values (v_other, 'enthusiast', 'idem-guest2@example.com');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_barista)::text, true);

  select idempotency_key into v_key from public.loyalty_consumptions where guest_id = v_guest limit 1;
  begin
    perform public.loyalty_consume(v_other, 'shop-xo-vsevolozhsk', 500, 0, 0, v_key);
  exception
    when others then
      v_failed := true;
  end;
  if not v_failed then
    raise exception 'ключ чужого гостя не отклонён';
  end if;

  -- Без ключа (default null) — старое поведение, unique-индекс NULL не блокирует.
  perform public.loyalty_consume(v_other, 'shop-xo-vsevolozhsk', 500, 0, 0);
  perform public.loyalty_consume(v_other, 'shop-xo-vsevolozhsk', 500, 0, 0);
  if (select count(*) from public.loyalty_consumptions where guest_id = v_other) <> 2 then
    raise exception 'вызовы без ключа не должны дедуплицироваться';
  end if;
end $$;

\echo '0056 ASSERT PASSED'
