-- Проверка идемпотентности 0058: workflow накатил миграцию ПОВТОРНО после
-- снапшота public._beans_expiry_before_reapply. Журнал не изменился,
-- read-time функции после повторного CREATE OR REPLACE считают так же.

\echo '== идемпотентность 0058: повторный накат не трогает данные и сохраняет расчёт =='
do $$
declare
  v_changed integer;
  v_shop text := 'shop-xo-vsevolozhsk';
  v_alive integer;
  v_expire timestamptz;
begin
  select count(*) into v_changed
  from public.beans_ledger l
  full join public._beans_expiry_before_reapply b
    on b.id = l.id
   and b.guest_id = l.guest_id
   and b.shop_id = l.shop_id
   and b.delta = l.delta
   and b.reason = l.reason
   and b.consumption_id is not distinct from l.consumption_id
   and b.created_at = l.created_at
  where l.id is null or b.id is null;
  if v_changed <> 0 then
    raise exception 'повторный накат 0058 изменил beans_ledger: % строк', v_changed;
  end if;

  if (select count(*) from public.beans_ledger)
     <> (select count(*) from public._beans_expiry_before_reapply) then
    raise exception 'изменилось число строк beans_ledger после повтора: %', (select count(*) from public.beans_ledger);
  end if;

  select public.loyalty_beans_alive('a0000000-0000-4000-8000-00000000000a', v_shop),
         public.loyalty_beans_expire_at('a0000000-0000-4000-8000-00000000000a', v_shop)
    into v_alive, v_expire;
  if v_alive <> 0 or v_expire >= now() then
    raise exception '(а) после повтора 0058 расчёт изменился: alive=%, expire_at=%', v_alive, v_expire;
  end if;

  select public.loyalty_beans_alive('b0000000-0000-4000-8000-00000000000b', v_shop) into v_alive;
  if v_alive <> 40 then
    raise exception '(б) после повтора 0058 ожидалось 40, получено %', v_alive;
  end if;

  select public.loyalty_beans_alive('d0000000-0000-4000-8000-00000000000d', v_shop) into v_alive;
  if v_alive <> 420 then
    raise exception '(г) после повтора 0058 ожидалось 420, получено %', v_alive;
  end if;
end $$;

\echo '0058 IDEMPOTENCY PASSED'
