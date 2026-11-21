-- =========================================================
-- Биллинг партнёров: учёт оплаты участия (без эквайринга)
-- =========================================================
-- Участие партнёров платное; первый тестовый месяц — условная оплата.
-- Оплата — банковским переводом по счёту, админ отмечает оплату вручную.
-- Эквайринга нет; неоплата НИЧЕГО не отключает (кофейни на карте видны,
-- функции работают) — только честные статусы и бейджи.
--
-- Цены и льготный срок — SQL-константы этого файла (единственное место
-- расчёта на стороне БД). Зеркало для приложения —
-- lib/types/billing.ts (BILLING_*); расхождение ловит офлайн-тест
-- supabase/partnerBillingMigration.test.ts.
--   первый счёт в истории партнёра — 100 ₽, последующие — 3000 ₽;
--   счёт 'issued' старше 10 дней читается как 'overdue'.
--
-- Статусы: 'issued' → 'paid' (админ отметил) / 'overdue' (виртуально, на
-- чтении) / 'cancelled' (админ отменил). 'overdue' в CHECK остаётся — вид
-- ниже может вернуть его как effective_status, но в таблицу он не пишется.
-- Просрочка считается НА ЧТЕНИИ (view partner_invoices_status_view): один
-- расчёт в одном месте, «вчера ещё issued — сегодня overdue» без UPDATE.
--
-- Доступ:
--   * select: партнёр (cafe_admin/roaster_admin со своей привязкой) читает
--     ТОЛЬКО свои счета, read-only; admin читает всё;
--   * insert/update/delete — никому напрямую (revoke; записи ходят только
--     через security definer RPC invoice_issue / invoice_issue_all /
--     invoice_mark_paid / invoice_cancel, внутри — проверка role='admin');
--   * гость (enthusiast) и бариста без политик — RLS отдаёт пусто.
--
-- Идемпотентность RPC:
--   * повторная выставка активного счёта за тот же период возвращает
--     существующий (already_exists=true), дублей нет; после 'cancel'
--     частичный unique индекс отпускает период — перевыставление разрешено;
--   * invoice_mark_paid по уже 'paid' — не ошибка, текущее состояние;
--     invoice_cancel по уже 'cancelled' — то же;
--   * 'paid' нельзя ни отменить, ни переотметить задним числом.
--
-- Идемпотентность файла: create table/index/view if not exists, create or
-- replace function, drop policy if exists + create, grant/revoke.
--
-- Зависимость: partner_profiles (0053) — RPC читает is_own и сид повторяет
-- флаг XO. Накатывать строго после 0053.
--
-- Проверка после наката:
--   select partner_kind, partner_ref, is_own from public.partner_profiles
--     where partner_ref = 'shop-xo-vsevolozhsk';
--   select * from public.partner_invoices_status_view limit 5;
--   select indexname from pg_indexes where tablename = 'partner_invoices';
--     -- partner_invoices_active_period_uidx (partial unique)
-- =========================================================

create table if not exists public.partner_invoices (
  id uuid primary key default gen_random_uuid(),
  partner_kind text not null check (partner_kind in ('cafe', 'roastery')),
  partner_ref text not null,
  -- Отчётный период 'YYYY-MM'.
  period text not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  amount_rubles integer not null check (amount_rubles > 0),
  status text not null default 'issued'
    check (status in ('issued', 'paid', 'overdue', 'cancelled')),
  issued_at timestamptz not null default now(),
  paid_at timestamptz,
  -- Какой админ отметил оплату (audit trail).
  paid_marked_by uuid references auth.users(id) on delete set null,
  comment text,
  created_at timestamptz not null default now()
);

-- Один АКТИВНЫЙ счёт на партнёра за период. Частичный индекс: отменённые
-- ('cancelled') свободный период возвращают — перевыставление разрешено.
create unique index if not exists partner_invoices_active_period_uidx
  on public.partner_invoices (partner_kind, partner_ref, period)
  where status <> 'cancelled';

-- Админские выборки: сводка по партнёрам/периодам и история.
create index if not exists partner_invoices_partner_idx
  on public.partner_invoices (partner_kind, partner_ref);

alter table public.partner_invoices enable row level security;

-- Прямые записи — отозваны у всех кроме service (RLS ей не пишется).
revoke insert, update, delete on public.partner_invoices from anon, authenticated;
grant select on public.partner_invoices to authenticated;

drop policy if exists "partner staff read own partner invoices" on public.partner_invoices;
create policy "partner staff read own partner invoices" on public.partner_invoices
  for select to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          (partner_invoices.partner_kind = 'cafe'
            and p.role = 'cafe_admin' and p.cafe_id = partner_invoices.partner_ref)
          or (partner_invoices.partner_kind = 'roastery'
            and p.role = 'roaster_admin' and p.roaster_id = partner_invoices.partner_ref)
        )
    )
  );

drop policy if exists "admin read all partner invoices" on public.partner_invoices;
create policy "admin read all partner invoices" on public.partner_invoices
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

-- Чтение со статусом просрочки — единственная реализация перехода
-- issued → overdue (10 дней = BILLING_GRACE_DAYS из lib/types/billing.ts).
-- security_invoker = on: view исполняется с правами вызывающего, поэтому
-- RLS базовой таблицы (свои счета / admin) продолжает резать выборку —
-- без этого view владельца (postgres) читал бы все счета для всех.
-- Требует Postgres 15+ (supabase-db — 15; CI postgres:16 — ок).
create or replace view public.partner_invoices_status_view
with (security_invoker = on) as
select i.*,
       case
         when i.status = 'issued' and i.issued_at < now() - interval '10 days' then 'overdue'
         else i.status
       end as effective_status
from public.partner_invoices i;

grant select on public.partner_invoices_status_view to authenticated;

-- =========================================================
-- Записи — только через RPC ниже (конвенция 0052: jsonb {ok, error?},
-- клиент показывает error как есть, честно и дословно).
-- =========================================================

-- Цены участия (единственное место расчёта на стороне БД — зеркало
-- lib/types/billing.ts, синхронность сторожит офлайн-тест).
--   первый счёт в истории партнёра — 100 ₽, последующие — 3000 ₽.

create or replace function public.invoice_issue(p_partner_kind text, p_partner_ref text, p_period text)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_invoice public.partner_invoices%rowtype;
  v_price integer;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Войдите, чтобы выставлять счета.');
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid and p.role = 'admin') then
    return jsonb_build_object('ok', false, 'error', 'Выставлять счета может только администратор.');
  end if;
  if p_partner_kind not in ('cafe', 'roastery') then
    return jsonb_build_object('ok', false, 'error', 'Неизвестный тип партнёра.');
  end if;
  if p_period is null or p_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    return jsonb_build_object('ok', false, 'error', 'Период должен быть в формате YYYY-MM.');
  end if;
  -- Счёт можно выставить только партнёру из каталога (0036).
  if p_partner_kind = 'cafe' then
    if not exists (select 1 from public.coffee_shops s where s.slug = p_partner_ref) then
      return jsonb_build_object('ok', false, 'error', 'Кофейня не найдена в реестре.');
    end if;
  else
    if not exists (select 1 from public.roasters r where r.slug = p_partner_ref) then
      return jsonb_build_object('ok', false, 'error', 'Обжарщик не найден в реестре.');
    end if;
  end if;
  -- Advisory-lock на партнёра ДО проверок, зависящих от состояния карточки:
  -- цена первого счёта читается из истории, а is_own — из partner_profiles;
  -- без сериализации параллельные вызовы за РАЗНЫЕ периоды оба увидят пустую
  -- историю и оба создадут «первый» счёт по 100 ₽, а гонка со сменой флага
  -- admin'ом даст счёт собственной точке. Тот же lock, что и в guard-триггере
  -- 0053 и в invoice_issue_all. Лок транзакционный — отпускается на commit.
  perform pg_advisory_xact_lock(hashtext(p_partner_kind || ':' || p_partner_ref));
  -- Собственная точка участвует без оплаты (0053, is_own).
  if exists (
    select 1 from public.partner_profiles pp
    where pp.partner_kind = p_partner_kind and pp.partner_ref = p_partner_ref and pp.is_own
  ) then
    return jsonb_build_object('ok', false, 'error', 'Собственная точка — счета не выставляются.');
  end if;
  -- Идемпотентность: активный счёт за этот период уже есть — возвращаем его.
  select * into v_invoice
  from public.partner_invoices
  where partner_kind = p_partner_kind and partner_ref = p_partner_ref
    and period = p_period and status <> 'cancelled'
  order by created_at desc
  limit 1;
  if found then
    return jsonb_build_object('ok', true, 'invoice', to_jsonb(v_invoice), 'already_exists', true);
  end if;
  -- Первый счёт в истории (любой статус, включая отменённые) — по цене
  -- тестового месяца; всё, что после, — по базовой.
  if exists (
    select 1 from public.partner_invoices
    where partner_kind = p_partner_kind and partner_ref = p_partner_ref
  ) then
    v_price := 3000;
  else
    v_price := 100;
  end if;
  begin
    insert into public.partner_invoices (partner_kind, partner_ref, period, amount_rubles)
    values (p_partner_kind, p_partner_ref, p_period, v_price)
    returning * into v_invoice;
  exception
    when unique_violation then
      -- Гонка двух одновременных выставлений: индекс решил раньше —
      -- отдаём существующий, дубль не плодим.
      select * into v_invoice
      from public.partner_invoices
      where partner_kind = p_partner_kind and partner_ref = p_partner_ref
        and period = p_period and status <> 'cancelled'
      order by created_at desc
      limit 1;
      return jsonb_build_object('ok', true, 'invoice', to_jsonb(v_invoice), 'already_exists', true);
  end;
  return jsonb_build_object('ok', true, 'invoice', to_jsonb(v_invoice), 'already_exists', false);
end;
$$;

-- Массовая выставка всем активным партнёрам каталога за период: собственные
-- точки (is_own) и партнёры с активным счётом за период пропускаются.
create or replace function public.invoice_issue_all(p_period text)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_partner record;
  v_price integer;
  v_issued integer := 0;
  v_existing integer := 0;
  v_own integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Войдите, чтобы выставлять счета.');
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid and p.role = 'admin') then
    return jsonb_build_object('ok', false, 'error', 'Выставлять счета может только администратор.');
  end if;
  if p_period is null or p_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    return jsonb_build_object('ok', false, 'error', 'Период должен быть в формате YYYY-MM.');
  end if;
  -- Детерминированный порядок обхода (ORDER BY slug): две параллельные
  -- массовые выставки берут advisory-lock'и партнёров в ОДНОМ порядке —
  -- взаимной блокировки (deadlock) между ними не будет.
  for v_partner in
    select 'cafe' as partner_kind, s.slug as partner_ref
    from public.coffee_shops s where s.status = 'active'
    union all
    select 'roastery', r.slug
    from public.roasters r where r.status = 'active'
    order by 2, 1
  loop
    -- Тот же advisory-lock, что и в invoice_issue, — параллельная одиночная
    -- выставка того же партнёра сериализуется с массовой.
    perform pg_advisory_xact_lock(hashtext(v_partner.partner_kind || ':' || v_partner.partner_ref));
    if exists (
      select 1 from public.partner_profiles pp
      where pp.partner_kind = v_partner.partner_kind
        and pp.partner_ref = v_partner.partner_ref and pp.is_own
    ) then
      v_own := v_own + 1;
      continue;
    end if;
    if exists (
      select 1 from public.partner_invoices i
      where i.partner_kind = v_partner.partner_kind and i.partner_ref = v_partner.partner_ref
        and i.period = p_period and i.status <> 'cancelled'
    ) then
      v_existing := v_existing + 1;
      continue;
    end if;
    if exists (
      select 1 from public.partner_invoices
      where partner_kind = v_partner.partner_kind and partner_ref = v_partner.partner_ref
    ) then
      v_price := 3000;
    else
      v_price := 100;
    end if;
    begin
      insert into public.partner_invoices (partner_kind, partner_ref, period, amount_rubles)
      values (v_partner.partner_kind, v_partner.partner_ref, p_period, v_price);
      v_issued := v_issued + 1;
    exception
      when unique_violation then
        -- Параллельное выставление этого же периода — не дублируем.
        v_existing := v_existing + 1;
    end;
  end loop;
  return jsonb_build_object(
    'ok', true,
    'issued', v_issued,
    'skipped_existing', v_existing,
    'skipped_own', v_own
  );
end;
$$;

-- Отметка оплаты админом. Идемпотентна: повторный вызов по уже 'paid'
-- возвращает текущее состояние без изменений.
create or replace function public.invoice_mark_paid(p_invoice_id uuid, p_comment text default null)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_invoice public.partner_invoices%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Войдите, чтобы отмечать оплату.');
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid and p.role = 'admin') then
    return jsonb_build_object('ok', false, 'error', 'Отмечать оплату может только администратор.');
  end if;
  select * into v_invoice from public.partner_invoices where id = p_invoice_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Счёт не найден.');
  end if;
  if v_invoice.status = 'paid' then
    return jsonb_build_object('ok', true, 'invoice', to_jsonb(v_invoice), 'already_paid', true);
  end if;
  if v_invoice.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error', 'Счёт отменён — оплату отметить нельзя.');
  end if;
  -- UPDATE по прежнему статусу 'issued': параллельный вызов (cancel/mark_paid)
  -- блокируется на строке, а после разблокировки WHERE перепроверяется
  -- (read committed) — проигравший видит 0 строк и честно отвечает по
  -- актуальному состоянию, а не перезаписывает чужой переход.
  update public.partner_invoices
  set status = 'paid',
      paid_at = now(),
      paid_marked_by = v_uid,
      comment = coalesce(nullif(btrim(p_comment), ''), comment)
  where id = p_invoice_id and status = 'issued'
  returning * into v_invoice;
  if not found then
    select * into v_invoice from public.partner_invoices where id = p_invoice_id;
    if v_invoice.status = 'paid' then
      return jsonb_build_object('ok', true, 'invoice', to_jsonb(v_invoice), 'already_paid', true);
    end if;
    if v_invoice.status = 'cancelled' then
      return jsonb_build_object('ok', false, 'error', 'Счёт отменён — оплату отметить нельзя.');
    end if;
    return jsonb_build_object('ok', false, 'error', 'Статус счёта изменился — повторите действие.');
  end if;
  return jsonb_build_object('ok', true, 'invoice', to_jsonb(v_invoice), 'already_paid', false);
end;
$$;

-- Отмена счёта админом. Идемпотентна: повторный вызов по 'cancelled' — ok.
-- Оплаченный счёт отменить нельзя (деньги пришли — только ручная коррекция
-- DBA, не кабинетной кнопкой).
create or replace function public.invoice_cancel(p_invoice_id uuid, p_comment text default null)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_invoice public.partner_invoices%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Войдите, чтобы отменять счета.');
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid and p.role = 'admin') then
    return jsonb_build_object('ok', false, 'error', 'Отменять счета может только администратор.');
  end if;
  select * into v_invoice from public.partner_invoices where id = p_invoice_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Счёт не найден.');
  end if;
  if v_invoice.status = 'cancelled' then
    return jsonb_build_object('ok', true, 'invoice', to_jsonb(v_invoice), 'already_cancelled', true);
  end if;
  if v_invoice.status = 'paid' then
    return jsonb_build_object('ok', false, 'error', 'Оплаченный счёт нельзя отменить.');
  end if;
  -- См. комментарий в invoice_mark_paid: WHERE по прежнему статусу +
  -- блокировка строки сериализуют конкурентные переходы.
  update public.partner_invoices
  set status = 'cancelled',
      comment = coalesce(nullif(btrim(p_comment), ''), comment)
  where id = p_invoice_id and status = 'issued'
  returning * into v_invoice;
  if not found then
    select * into v_invoice from public.partner_invoices where id = p_invoice_id;
    if v_invoice.status = 'cancelled' then
      return jsonb_build_object('ok', true, 'invoice', to_jsonb(v_invoice), 'already_cancelled', true);
    end if;
    if v_invoice.status = 'paid' then
      return jsonb_build_object('ok', false, 'error', 'Оплаченный счёт нельзя отменить.');
    end if;
    return jsonb_build_object('ok', false, 'error', 'Статус счёта изменился — повторите действие.');
  end if;
  return jsonb_build_object('ok', true, 'invoice', to_jsonb(v_invoice), 'already_cancelled', false);
end;
$$;

revoke all on function public.invoice_issue(text, text, text) from public;
grant execute on function public.invoice_issue(text, text, text) to anon, authenticated;

revoke all on function public.invoice_issue_all(text) from public;
grant execute on function public.invoice_issue_all(text) to anon, authenticated;

revoke all on function public.invoice_mark_paid(uuid, text) from public;
grant execute on function public.invoice_mark_paid(uuid, text) to anon, authenticated;

revoke all on function public.invoice_cancel(uuid, text) from public;
grant execute on function public.invoice_cancel(uuid, text) to anon, authenticated;

-- Сид (повтор 0053 на случай, если 0054 накатывают отдельно/вручную):
-- XO COFFEE Всеволожск — собственная точка, участие без оплаты.
insert into public.partner_profiles (partner_kind, partner_ref, is_own)
select 'cafe', 'shop-xo-vsevolozhsk', true
where exists (select 1 from public.coffee_shops s where s.slug = 'shop-xo-vsevolozhsk')
on conflict (partner_kind, partner_ref) do update set is_own = true;

update public.partner_profiles
set is_own = true
where partner_kind = 'cafe' and partner_ref = 'shop-xo-vsevolozhsk';
