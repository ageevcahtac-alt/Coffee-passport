-- Идемпотентность повторного наката 0053 + 0054: снапшот до re-apply
-- (снимается workflow'ом) сравнивается с состоянием после; плюс триггеры и
-- сид XO на месте, дублей карточек/счетов не появилось.

\echo '== 0053+0054: повторный накат ничего не дублирует и ничего не ломает =='
do $$
declare
  v_expected record;
  v_actual record;
  v_triggers integer;
begin
  select * into v_expected from public._billing_reapply_check;
  select (select count(*) from public.partner_profiles) as profiles,
         (select count(*) from public.partner_invoices) as invoices,
         (select count(*) from public.partner_profiles where is_own) as own_profiles
  into v_actual;

  if v_actual.profiles <> v_expected.profiles
     or v_actual.invoices <> v_expected.invoices
     or v_actual.own_profiles <> v_expected.own_profiles then
    raise exception 're-apply изменил данные: было %, стало %', v_expected, v_actual;
  end if;

  select count(*) into v_triggers
  from pg_trigger
  where tgname in ('partner_profiles_partner_exists', 'partner_profiles_guard_is_own')
    and tgrelid = 'public.partner_profiles'::regclass;
  if v_triggers <> 2 then
    raise exception 'триггеров partner_profiles после re-apply: % вместо 2', v_triggers;
  end if;

  -- Сид XO — ровно одна карточка, флаг на месте (re-apply не плодит дубли).
  if (select count(*) from public.partner_profiles where partner_ref = 'shop-xo-vsevolozhsk') <> 1 then
    raise exception 'карточек XO после re-apply не одна';
  end if;
  if not exists (select 1 from public.partner_profiles where partner_ref = 'shop-xo-vsevolozhsk' and is_own) then
    raise exception 'is_own XO потерян после re-apply';
  end if;
end $$;

drop table public._billing_reapply_check;

\echo 'IDEMPOTENCY PASSED'
