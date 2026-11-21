-- Харнесс интеграционного прогона миграций 0053 (карточки предприятий) и
-- 0054 (биллинг партнёров) — workflow migration-test, job
-- partner-profiles-billing. 0054 зависит от 0053 (is_own, сид XO), поэтому
-- обе гоняются в одном job'е: harness → 0053 → assert 0053 → 0054 → assert
-- 0054 → re-apply обеих → idempotentCheck. Воспроизводит минимальный
-- док-миграционный скелет: auth.users, стаб auth.uid() (читает
-- request.jwt.claims — как в образе supabase/postgres), роли
-- anon/authenticated (в чистом postgres:16 их нет), profiles с привязками
-- cafe_id/roaster_id и каталоги coffee_shops/roasters (0036) в объёме,
-- нужном миграциям. RLS profiles не воспроизводим: политики partner_* читают
-- profiles подзапросом от имени вызывающего — даём грант SELECT, как на проде
-- (0050 выдал authenticated SELECT на profiles, чтение каталогов публичное).

create schema if not exists auth;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  created_at timestamptz not null default now()
);

create role anon nologin;
create role authenticated nologin;

-- auth.uid() — как в Supabase: sub из JWT-claims; в тесте выставляем GUC.
create or replace function auth.uid()
returns uuid
language sql stable
as $$
  select case
    when btrim(coalesce(current_setting('request.jwt.claims', true), '')) = '' then null
    else (current_setting('request.jwt.claims', true)::jsonb ->> 'sub')::uuid
  end
$$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'enthusiast',
  cafe_id text,
  roaster_id text,
  barista_id text,
  display_name text,
  email text,
  created_at timestamptz not null default now()
);

-- Каталог 0036: у coffee_shops.slug / roasters.slug общий уникальный текстовый
-- ключ — на нём держится partner_ref обеих миграций.
create table public.coffee_shops (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  status text not null default 'active',
  created_at timestamptz not null default now()
);

create table public.roasters (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  status text not null default 'active',
  created_at timestamptz not null default now()
);

insert into auth.users (email) values
  ('admin@example.com'),
  ('cafe-a@example.com'),
  ('cafe-own@example.com'),
  ('roaster-a@example.com'),
  ('barista-a@example.com'),
  ('guest@example.com');

insert into public.profiles (id, role, cafe_id, roaster_id, barista_id, display_name, email)
select u.id,
       case u.email
         when 'admin@example.com' then 'admin'
         when 'cafe-a@example.com' then 'cafe_admin'
         when 'cafe-own@example.com' then 'cafe_admin'
         when 'roaster-a@example.com' then 'roaster_admin'
         when 'barista-a@example.com' then 'barista'
         else 'enthusiast'
       end,
       case when u.email = 'cafe-a@example.com' then 'shop-a'
            when u.email = 'cafe-own@example.com' then 'shop-own'
            when u.email = 'barista-a@example.com' then 'shop-a' end,
       case when u.email = 'roaster-a@example.com' then 'roaster-a' end,
       case when u.email = 'barista-a@example.com' then 'barista-1' end,
       u.email,
       u.email
from auth.users u;

-- shop-own / shop-xo-vsevolozhsk — «собственные точки» (сид is_own), shop-paused
-- и roaster-paused — неактивные (invoice_issue_all их пропускает).
insert into public.coffee_shops (slug, name, status) values
  ('shop-a', 'Кофейня А', 'active'),
  ('shop-b', 'Кофейня Б', 'active'),
  ('shop-own', 'Кофейня Собственная', 'active'),
  ('shop-xo-vsevolozhsk', 'XO COFFEE Всеволожск', 'active'),
  ('shop-paused', 'Кофейня Приостановленная', 'paused');

insert into public.roasters (slug, name, status) values
  ('roaster-a', 'Обжарщик А', 'active'),
  ('roaster-paused', 'Обжарщик Приостановленный', 'paused');

grant usage on schema public to anon, authenticated;
-- auth.uid() политики/RPC вызывают под ролью authenticated — без USAGE на
-- схему auth харнесс падал бы на разрешении функции в политике.
grant usage on schema auth to anon, authenticated;
grant select on public.profiles, public.coffee_shops, public.roasters to anon, authenticated;
