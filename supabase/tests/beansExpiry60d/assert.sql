-- Проверки 0058 после первого наката: сгорание 60 дней от последнего
-- начисления, цепочка положительных дельт beans_ledger без воскрешения,
-- ручное начисление без чека, списания не продлевают таймер и не рвут цепочку.
-- Все даты в beans_ledger заданы явно через created_at от now().

\echo '== (а) тишина 61 день: alive = 0, expire_at в прошлом =='
do $$
declare
  v_guest uuid := 'a0000000-0000-4000-8000-00000000000a';
  v_shop text := 'shop-xo-vsevolozhsk';
  v_last timestamptz := now() - interval '61 days';
  v_alive integer;
  v_expire timestamptz;
begin
  insert into public.loyalty_consumptions (guest_id, shop_id, gross_amount, created_at)
  values (v_guest, v_shop, 2500, v_last);
  insert into public.beans_ledger (guest_id, shop_id, delta, reason, created_at) values
    (v_guest, v_shop, 300, 'welcome', now() - interval '80 days'),
    (v_guest, v_shop, 50, 'earn', v_last);

  select public.loyalty_beans_alive(v_guest, v_shop),
         public.loyalty_beans_expire_at(v_guest, v_shop)
    into v_alive, v_expire;

  if v_alive <> 0 then
    raise exception '(а) после 61 дня тишины alive ожидался 0, получено %', v_alive;
  end if;
  if v_expire is null or v_expire >= now() then
    raise exception '(а) expire_at ожидался в прошлом (%) , получено %', v_last + interval '60 days', v_expire;
  end if;
  if v_expire <> v_last + interval '60 days' then
    raise exception '(а) expire_at ожидался %, получено %', v_last + interval '60 days', v_expire;
  end if;
end $$;

\echo '== (б) НЕ-воскрешение: начисления 100 и 90 дней назад сгорели, новое сегодня даёт только своё =='
do $$
declare
  v_guest uuid := 'b0000000-0000-4000-8000-00000000000b';
  v_shop text := 'shop-xo-vsevolozhsk';
  v_today timestamptz := now();
  v_alive integer;
  v_expire timestamptz;
begin
  insert into public.beans_ledger (guest_id, shop_id, delta, reason, created_at) values
    (v_guest, v_shop, 300, 'welcome', now() - interval '100 days'),
    (v_guest, v_shop, 100, 'earn', now() - interval '90 days');

  select public.loyalty_beans_alive(v_guest, v_shop) into v_alive;
  if v_alive <> 0 then
    raise exception '(б) до нового начисления старый баланс уже должен быть 0, получено %', v_alive;
  end if;

  insert into public.beans_ledger (guest_id, shop_id, delta, reason, created_at)
  values (v_guest, v_shop, 40, 'earn', v_today);

  select public.loyalty_beans_alive(v_guest, v_shop),
         public.loyalty_beans_expire_at(v_guest, v_shop)
    into v_alive, v_expire;

  if v_alive <> 40 then
    raise exception '(б) воскрешение сгоревших зёрен: ожидалось 40, получено %', v_alive;
  end if;
  if v_expire <> v_today + interval '60 days' then
    raise exception '(б) expire_at ожидался %, получено %', v_today + interval '60 days', v_expire;
  end if;
end $$;

\echo '== (в) ручное начисление без строки в loyalty_consumptions продлевает таймер и держит баланс =='
do $$
declare
  v_guest uuid := 'c0000000-0000-4000-8000-00000000000c';
  v_shop text := 'shop-xo-vsevolozhsk';
  v_check timestamptz := now() - interval '50 days';
  v_manual timestamptz := now() - interval '20 days';
  v_alive integer;
  v_expire timestamptz;
begin
  insert into public.loyalty_consumptions (guest_id, shop_id, gross_amount, created_at)
  values (v_guest, v_shop, 15000, v_check);
  insert into public.beans_ledger (guest_id, shop_id, delta, reason, consumption_id, created_at)
  select v_guest, v_shop, 300, 'welcome', c.id, v_check
  from public.loyalty_consumptions c
  where c.guest_id = v_guest and c.shop_id = v_shop;
  -- Ручное начисление владельцем: положительная дельта БЕЗ чека.
  insert into public.beans_ledger (guest_id, shop_id, delta, reason, consumption_id, created_at)
  values (v_guest, v_shop, 150, 'earn', null, v_manual);

  select public.loyalty_beans_alive(v_guest, v_shop),
         public.loyalty_beans_expire_at(v_guest, v_shop)
    into v_alive, v_expire;

  if v_alive <> 450 then
    raise exception '(в) alive ожидался 450 (300 + 150), получено %', v_alive;
  end if;
  if v_expire <> v_manual + interval '60 days' then
    raise exception '(в) ручное начисление не продлило таймер: ожидался %, получено %',
      v_manual + interval '60 days', v_expire;
  end if;
end $$;

\echo '== (г) активный гость (начисления каждые ~30 дней, включая ровно 60 дней) — жив весь баланс цепочки =='
do $$
declare
  v_guest uuid := 'd0000000-0000-4000-8000-00000000000d';
  v_shop text := 'shop-xo-vsevolozhsk';
  v_last timestamptz := now() - interval '5 days';
  v_alive integer;
  v_expire timestamptz;
begin
  insert into public.beans_ledger (guest_id, shop_id, delta, reason, created_at) values
    (v_guest, v_shop, 300, 'welcome', now() - interval '120 days'),
    (v_guest, v_shop, 30, 'earn', now() - interval '90 days'),
    (v_guest, v_shop, 30, 'earn', now() - interval '60 days'),
    (v_guest, v_shop, 30, 'earn', now() - interval '30 days'),
    (v_guest, v_shop, 30, 'earn', v_last);

  select public.loyalty_beans_alive(v_guest, v_shop),
         public.loyalty_beans_expire_at(v_guest, v_shop)
    into v_alive, v_expire;

  if v_alive <> 420 then
    raise exception '(г) вся цепочка должна быть живой (420), получено %', v_alive;
  end if;
  if v_expire <> v_last + interval '60 days' then
    raise exception '(г) expire_at ожидался %, получено %', v_last + interval '60 days', v_expire;
  end if;
end $$;

\echo '== (д) списание (delta < 0) не создаёт разрыв цепочки и не продлевает таймер =='
do $$
declare
  v_guest uuid := 'e0000000-0000-4000-8000-00000000000e';
  v_shop text := 'shop-xo-vsevolozhsk';
  v_last timestamptz := now() - interval '30 days';
  v_alive integer;
  v_expire timestamptz;
begin
  insert into public.beans_ledger (guest_id, shop_id, delta, reason, created_at) values
    (v_guest, v_shop, 300, 'welcome', now() - interval '50 days'),
    (v_guest, v_shop, -100, 'redeem', now() - interval '40 days'),
    (v_guest, v_shop, 60, 'earn', v_last);

  select public.loyalty_beans_alive(v_guest, v_shop),
         public.loyalty_beans_expire_at(v_guest, v_shop)
    into v_alive, v_expire;

  if v_alive <> 260 then
    raise exception '(д) списание учитывается в сумме без разрыва цепочки: ожидалось 260, получено %', v_alive;
  end if;
  if v_expire <> v_last + interval '60 days' then
    raise exception '(д) expire_at ожидался %, получено %', v_last + interval '60 days', v_expire;
  end if;
end $$;

do $$
declare
  v_guest uuid := 'e0000000-0000-4000-8000-00000000000f';
  v_shop text := 'shop-xo-vsevolozhsk';
  v_accrual timestamptz := now() - interval '100 days';
  v_alive integer;
  v_expire timestamptz;
begin
  insert into public.beans_ledger (guest_id, shop_id, delta, reason, created_at) values
    (v_guest, v_shop, 300, 'welcome', v_accrual),
    (v_guest, v_shop, -50, 'redeem', now() - interval '5 days');

  select public.loyalty_beans_alive(v_guest, v_shop),
         public.loyalty_beans_expire_at(v_guest, v_shop)
    into v_alive, v_expire;

  if v_alive <> 0 then
    raise exception '(д) недавнее списание не должно оживлять баланс без начислений: ожидался 0, получено %', v_alive;
  end if;
  if v_expire <> v_accrual + interval '60 days' or v_expire >= now() then
    raise exception '(д) списание не должно продлевать expire_at: ожидался %, получено %',
      v_accrual + interval '60 days', v_expire;
  end if;
end $$;

\echo '== границы: пустой журнал, чужая кофейня, несколько разрывов подряд =='
do $$
declare
  v_empty uuid := 'f0000000-0000-4000-8000-00000000000f';
  v_guest uuid := 'b0000000-0000-4000-8000-00000000000b';
  v_shop text := 'shop-xo-vsevolozhsk';
  v_alive integer;
  v_expire timestamptz;
begin
  select public.loyalty_beans_alive(v_empty, v_shop),
         public.loyalty_beans_expire_at(v_empty, v_shop)
    into v_alive, v_expire;
  if v_alive <> 0 or v_expire is not null then
    raise exception 'пустой журнал: ожидалось alive=0 и expire_at=null, получено % / %', v_alive, v_expire;
  end if;

  -- Начисление в другой кофейне не продлевает таймер пилотной.
  insert into public.beans_ledger (guest_id, shop_id, delta, reason, created_at)
  values (v_guest, 'shop-other', 500, 'earn', now());

  select public.loyalty_beans_alive(v_guest, v_shop),
         public.loyalty_beans_expire_at(v_guest, v_shop)
    into v_alive, v_expire;
  if v_alive <> 40 or v_expire <= now() + interval '59 days' then
    raise exception 'изоляция по shop_id нарушена: alive=%, expire_at=%', v_alive, v_expire;
  end if;

  -- Два разрыва подряд: жив только сегмент после последнего разрыва.
  insert into public.beans_ledger (guest_id, shop_id, delta, reason, created_at) values
    (v_empty, v_shop, 200, 'earn', now() - interval '200 days'),
    (v_empty, v_shop, 100, 'earn', now() - interval '130 days'),
    (v_empty, v_shop, 70, 'earn', now() - interval '70 days'),
    (v_empty, v_shop, -20, 'redeem', now() - interval '10 days'),
    (v_empty, v_shop, 25, 'earn', now());

  select public.loyalty_beans_alive(v_empty, v_shop) into v_alive;
  if v_alive <> 25 then
    raise exception 'после двух разрывов жив только последний сегмент (25), получено %', v_alive;
  end if;
end $$;

\echo '== границы: ровно 60 дней тишины ещё живо; одинаковый created_at у двух начислений =='
do $$
declare
  v_guest uuid := 'f0000000-0000-4000-8000-00000000000f';
  v_shop text := 'shop-edge-60d';
  v_last timestamptz := now() - interval '60 days';
  v_same timestamptz := now() - interval '10 days';
  v_alive integer;
  v_expire timestamptz;
begin
  -- Внутри одной транзакции now() фиксировано: тишина ровно 60 дней (не > 60).
  insert into public.beans_ledger (guest_id, shop_id, delta, reason, created_at) values
    (v_guest, v_shop, 100, 'earn', v_last),
    (v_guest, v_shop, -30, 'redeem', now() - interval '1 day');

  select public.loyalty_beans_alive(v_guest, v_shop),
         public.loyalty_beans_expire_at(v_guest, v_shop)
    into v_alive, v_expire;
  if v_alive <> 70 or v_expire <> now() then
    raise exception 'ровно 60 дней тишины: ожидалось alive=70 и expire_at=now(), получено % / %', v_alive, v_expire;
  end if;

  -- Два начисления с одним created_at: разрыва между ними нет (gap = 0).
  insert into public.beans_ledger (guest_id, shop_id, delta, reason, created_at) values
    (v_guest, v_shop, 50, 'earn', v_same),
    (v_guest, v_shop, 70, 'earn', v_same);

  select public.loyalty_beans_alive(v_guest, v_shop),
         public.loyalty_beans_expire_at(v_guest, v_shop)
    into v_alive, v_expire;
  if v_alive <> 190 or v_expire <> v_same + interval '60 days' then
    raise exception 'одинаковый created_at: ожидалось alive=190, получено % / %', v_alive, v_expire;
  end if;
end $$;

\echo '0058 ASSERT PASSED'
