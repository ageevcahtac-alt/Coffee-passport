-- Харнесс интеграционного прогона 0058 (сгорание зёрен 60 дней от последнего
-- начисления) на чистом postgres:16: auth.users, loyalty_consumptions и
-- beans_ledger по схеме 0040 + СТАРЫЕ read-time функции 0040 (90 дней от
-- последнего чека), чтобы проверить их замену миграцией 0058.
-- Дальше workflow накатывает 0058 дважды (между накатами — assert.sql и
-- снапшот журнала).

create schema if not exists auth;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  created_at timestamptz not null default now()
);

create table public.loyalty_consumptions (
  id uuid primary key default gen_random_uuid(),
  guest_id uuid not null references auth.users(id) on delete cascade,
  shop_id text not null,
  gross_amount numeric not null check (gross_amount > 0),
  beans_redeemed integer not null default 0 check (beans_redeemed >= 0),
  card_amount numeric not null default 0 check (card_amount >= 0),
  cash_amount numeric not null default 0 check (cash_amount >= 0),
  beans_earned integer not null default 0 check (beans_earned >= 0),
  welcome_granted integer not null default 0 check (welcome_granted >= 0),
  created_at timestamptz not null default now()
);

create table public.beans_ledger (
  id uuid primary key default gen_random_uuid(),
  guest_id uuid not null references auth.users(id) on delete cascade,
  shop_id text not null,
  delta integer not null check (delta <> 0),
  reason text not null check (reason in ('welcome', 'earn', 'redeem')),
  consumption_id uuid references public.loyalty_consumptions(id) on delete set null,
  created_at timestamptz not null default now()
);

create index idx_beans_ledger_guest_created on public.beans_ledger(guest_id, created_at);

create or replace function public.loyalty_beans_alive(p_guest_id uuid, p_shop_id text)
returns integer language sql stable as $$
  select coalesce(sum(bl.delta), 0)::integer
  from public.beans_ledger bl
  where bl.guest_id = p_guest_id and bl.shop_id = p_shop_id
    and bl.created_at >= (
      select max(c.created_at) - interval '90 days'
      from public.loyalty_consumptions c
      where c.guest_id = p_guest_id and c.shop_id = p_shop_id
    );
$$;

create or replace function public.loyalty_beans_expire_at(p_guest_id uuid, p_shop_id text)
returns timestamptz language sql stable as $$
  select max(created_at) + interval '90 days'
  from public.loyalty_consumptions
  where guest_id = p_guest_id and shop_id = p_shop_id;
$$;

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000000a', 'silent-61d@example.com'),
  ('b0000000-0000-4000-8000-00000000000b', 'no-resurrect@example.com'),
  ('c0000000-0000-4000-8000-00000000000c', 'manual-accrual@example.com'),
  ('d0000000-0000-4000-8000-00000000000d', 'active-chain@example.com'),
  ('e0000000-0000-4000-8000-00000000000e', 'redeem-no-break@example.com'),
  ('e0000000-0000-4000-8000-00000000000f', 'redeem-no-extend@example.com'),
  ('f0000000-0000-4000-8000-00000000000f', 'empty-ledger@example.com');
