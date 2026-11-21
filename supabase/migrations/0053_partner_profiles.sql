-- =========================================================
-- Карточка предприятия партнёра (кофейня / обжарщик)
-- =========================================================
-- Полные реквизиты для быстрого взаимодействия: юрформа, ИНН/ОГРН,
-- расчётный счёт, банк, адреса, контактное лицо. Админ видит карточки всех
-- партнёров в реестре и может звонить/писать одним тапом (tel:/mailto:),
-- партнёр заполняет свою карточку в собственном кабинете.
--
-- partner_ref — общий ключ реестров: coffee_shops.slug / roasters.slug
-- (тот же текст, что profiles.cafe_id / profiles.roaster_id). Одна колонка
-- не может ссылаться на две таблицы, поэтому FK заменён constraint-trigger'ом
-- partner_profiles_partner_exists: вставка/смена ссылки проверяет, что
-- кофейня (roastery — обжарщик) реально есть в каталоге 0036. RESTRICT
-- по смыслу: удаление строки каталога не должно молча тащить за собой
-- реквизиты — каталог чистится осознанным DBA-действием.
--
-- Все форматы реквизитов дублируются CHECK-ограничениями на уровне БД
-- (клиентская валидация в lib/types/partnerProfile.ts — только для
-- мгновенной подсветки; последнее слово — здесь):
--   ИНН — 10 (ИП) или 12 (физлицо) цифр; ОГРН — 13 (ОГРН) или 15 (ОГРНИП);
--   расчётный и корсчёт — ровно 20 цифр; БИК — 9 цифр. NULL — «не заполнено».
--
-- Заполненность карточки (плашка в кабинете и статусы в реестре админа)
-- считается в приложении из обязательного набора: legal_name, inn,
-- contact_person, contact_phone, contact_email, actual_address
-- (lib/types/partnerProfile.ts, функция partnerProfileCompletion) — данных
-- состояний хранить негде, деривация на чтении всегда актуальна.
--
-- Доступ:
--   * select/insert/update — владелец точки (profiles: role='cafe_admin' +
--     cafe_id=partner_ref либо role='roaster_admin' + roaster_id=partner_ref)
--     — только СВОЯ карточка; admin — все карточки. WITH CHECK не даёт
--     перепривязать карточку к чужой точке;
--   * delete — никому (revoke; каталог и реквизиты не удаляются из кабинетов);
--   * гость (enthusiast) и бариста политик не имеют — RLS молча отдаёт пусто.
--
-- is_own — «собственная точка» (биллинг 0054 таким карточкам счета не
-- выставляет). Сид: XO COFFEE Всеволожск — собственная точка владельца
-- платформы. Вставка только если кофейня уже есть в каталоге (на проде есть;
-- без строки каталога сид молча пропускается, миграция не падает).
--
-- Идемпотентность: create table/index/trigger if not exists, create or
-- replace function, drop policy/trigger if exists + create, grant/revoke.
--
-- Проверка после наката:
--   select partner_kind, partner_ref, is_own from public.partner_profiles;
--   select indexname from pg_indexes where tablename = 'partner_profiles';
--     -- partner_profiles_partner_uidx (unique)
-- =========================================================

create table if not exists public.partner_profiles (
  id uuid primary key default gen_random_uuid(),
  -- 'cafe' — кофейня (partner_ref = coffee_shops.slug),
  -- 'roastery' — обжарщик (partner_ref = roasters.slug).
  partner_kind text not null check (partner_kind in ('cafe', 'roastery')),
  partner_ref text not null,
  legal_form text check (legal_form is null or legal_form in ('ip', 'ooo')),
  legal_name text,
  -- Только цифры, 10 (юрлицо/ИП) или 12 (физлицо) знаков.
  inn text check (inn is null or inn ~ '^[0-9]{10}([0-9]{2})?$'),
  -- Только цифры, 13 (ОГРН) или 15 (ОГРНИП) знаков.
  ogrn text check (ogrn is null or ogrn ~ '^[0-9]{13}([0-9]{2})?$'),
  -- Расчётный счёт — ровно 20 цифр.
  bank_account text check (bank_account is null or bank_account ~ '^[0-9]{20}$'),
  bank_name text,
  -- БИК — ровно 9 цифр.
  bik text check (bik is null or bik ~ '^[0-9]{9}$'),
  -- Корреспондентский счёт — ровно 20 цифр.
  corr_account text check (corr_account is null or corr_account ~ '^[0-9]{20}$'),
  legal_address text,
  actual_address text,
  contact_person text,
  contact_position text,
  contact_phone text,
  contact_email text,
  -- Собственная точка владельца платформы — участие без оплаты (0054).
  is_own boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Одна карточка на партнёра. Полный (не частичный) unique индекс: у карточки
-- нет «отменённого» состояния, за которое можно зацепить предикат, а
-- требование «одна карточка на партнёра» звучит без оговорок — индекс
-- запрещает и дубли, и перевыставление. Как следствие PostgREST-upsert
-- (on_conflict=partner_kind,partner_ref) работает без предиката частичного
-- индекса (частичный unique не дался бы ON CONFLICT без указания where).
create unique index if not exists partner_profiles_partner_uidx
  on public.partner_profiles (partner_kind, partner_ref);

-- Ссылочная целостность partner_ref -> каталог (0036): обе таблицы имеют
-- общий уникальный ключ slug, но одна колонка не может нести два FK —
-- проверка существования вынесена в constraint-trigger ниже.
create or replace function public.partner_profiles_assert_partner_exists()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if new.partner_kind = 'cafe' then
    if not exists (select 1 from public.coffee_shops s where s.slug = new.partner_ref) then
      raise exception 'Кофейня "%" не найдена в реестре (coffee_shops.slug).', new.partner_ref
        using errcode = 'foreign_key_violation';
    end if;
  elsif new.partner_kind = 'roastery' then
    if not exists (select 1 from public.roasters r where r.slug = new.partner_ref) then
      raise exception 'Обжарщик "%" не найден в реестре (roasters.slug).', new.partner_ref
        using errcode = 'foreign_key_violation';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists partner_profiles_partner_exists on public.partner_profiles;
create constraint trigger partner_profiles_partner_exists
  after insert or update of partner_kind, partner_ref on public.partner_profiles
  deferrable initially immediate
  for each row execute function public.partner_profiles_assert_partner_exists();

-- Флаг is_own решает, выставляются ли точке счета (0054) — менять его
-- партнёру нельзя ни в какую сторону (true → бесплатное участие, false →
-- «включить» счета на собственной точке). На INSERT old.is_own — NULL, а на
-- UPDATE охраняем ЛЮБОЕ изменение значения. Разрешено админу
-- (role='admin' из profiles) и служебному контуру: у PostgREST-вызовов
-- всегда есть auth.uid(), NULL — миграции/сид и service_role-маршруты (они
-- и так вне RLS, здесь триггер им не указ).
create or replace function public.partner_profiles_guard_is_own()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  -- Сериализация с выставлением счетов (0054): invoice_issue / invoice_issue_all
  -- берут тот же advisory-lock на партнёра — параллельная смена флага и
  -- выставление счёта не разъедутся между собой.
  if (tg_op = 'INSERT' and new.is_own is true)
     or (tg_op = 'UPDATE' and new.is_own is distinct from old.is_own) then
    perform pg_advisory_xact_lock(hashtext(new.partner_kind || ':' || new.partner_ref));
  end if;
  if auth.uid() is not null
     and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
     and (
       (tg_op = 'INSERT' and new.is_own is true)
       or (tg_op = 'UPDATE' and new.is_own is distinct from old.is_own)
     ) then
    raise exception 'Флаг «собственная точка» может менять только администратор.';
  end if;
  return new;
end;
$$;

drop trigger if exists partner_profiles_guard_is_own on public.partner_profiles;
create trigger partner_profiles_guard_is_own
  before insert or update on public.partner_profiles
  for each row execute function public.partner_profiles_guard_is_own();

alter table public.partner_profiles enable row level security;

-- Удаления карточек нет ни у кого; чтение/запись — только authenticated
-- (anon не получает grant'ов — гость без входа карточек не видит).
revoke delete on public.partner_profiles from anon, authenticated;
grant select, insert, update on public.partner_profiles to authenticated;

-- Владелец точки: своя карточка (read).
drop policy if exists "partner staff read own partner profile" on public.partner_profiles;
create policy "partner staff read own partner profile" on public.partner_profiles
  for select to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          (partner_profiles.partner_kind = 'cafe'
            and p.role = 'cafe_admin' and p.cafe_id = partner_profiles.partner_ref)
          or (partner_profiles.partner_kind = 'roastery'
            and p.role = 'roaster_admin' and p.roaster_id = partner_profiles.partner_ref)
        )
    )
  );

-- Владелец точки: своя карточка (create).
drop policy if exists "partner staff insert own partner profile" on public.partner_profiles;
create policy "partner staff insert own partner profile" on public.partner_profiles
  for insert to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          (partner_profiles.partner_kind = 'cafe'
            and p.role = 'cafe_admin' and p.cafe_id = partner_profiles.partner_ref)
          or (partner_profiles.partner_kind = 'roastery'
            and p.role = 'roaster_admin' and p.roaster_id = partner_profiles.partner_ref)
        )
    )
  );

-- Владелец точки: своя карточка (update). USING и WITH CHECK совпадают —
-- перепривязать карточку к другой точке/типу нельзя.
drop policy if exists "partner staff update own partner profile" on public.partner_profiles;
create policy "partner staff update own partner profile" on public.partner_profiles
  for update to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          (partner_profiles.partner_kind = 'cafe'
            and p.role = 'cafe_admin' and p.cafe_id = partner_profiles.partner_ref)
          or (partner_profiles.partner_kind = 'roastery'
            and p.role = 'roaster_admin' and p.roaster_id = partner_profiles.partner_ref)
        )
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          (partner_profiles.partner_kind = 'cafe'
            and p.role = 'cafe_admin' and p.cafe_id = partner_profiles.partner_ref)
          or (partner_profiles.partner_kind = 'roastery'
            and p.role = 'roaster_admin' and p.roaster_id = partner_profiles.partner_ref)
        )
    )
  );

-- Админ: все карточки (read/create/update). DELETE остаётся отозванным
-- грантом выше — политика for all его не возвращает.
drop policy if exists "admin manage all partner profiles" on public.partner_profiles;
create policy "admin manage all partner profiles" on public.partner_profiles
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

-- Сид: XO COFFEE Всеволожск — собственная точка владельца платформы.
-- Вставляем заглушку только если кофейня уже в каталоге; если карточка уже
-- есть (0054 повторяет сид) — поднимаем флаг. Осознанный инвариант: сид —
-- источник истины, повторный накат миграции ВОССТАНАВЛИВАЕТ is_own=true
-- (idempotentCheck это пинит); отключение участия без оплаты — действие
-- админа в кабинете, а не повтор миграций.
insert into public.partner_profiles (partner_kind, partner_ref, is_own)
select 'cafe', 'shop-xo-vsevolozhsk', true
where exists (select 1 from public.coffee_shops s where s.slug = 'shop-xo-vsevolozhsk')
on conflict (partner_kind, partner_ref) do update set is_own = true;

update public.partner_profiles
set is_own = true
where partner_kind = 'cafe' and partner_ref = 'shop-xo-vsevolozhsk';
