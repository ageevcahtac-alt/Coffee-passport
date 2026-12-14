-- Харнесс интеграционного прогона 0056 (идемпотентность лояльности) на
-- чистом postgres:16: минимальная схема 0040 + read-time функции (сгорание — 0058),
-- бариста shop-xo-vsevolozhsk и гость. Дальше workflow накатывает 0046,
-- затем 0056 дважды (между накатами — assert.sql и снапшот).

create schema if not exists auth;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  created_at timestamptz not null default now()
);

create role anon nologin;
create role authenticated nologin;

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
  barista_id text,
  display_name text,
  email text
);

create table public.shop_ranks (
  id uuid primary key default gen_random_uuid(),
  shop_id text not null,
  circuit text not null default 'hall',
  rank_name text not null,
  rank_order integer not null default 0,
  color_hex text not null default '#BE4136',
  beans_percent integer not null default 0,
  required_spend_30d numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, circuit, rank_name)
);

create table public.guest_shop_statuses (
  id uuid primary key default gen_random_uuid(),
  guest_id uuid not null references auth.users(id) on delete cascade,
  shop_id text not null,
  current_rank_id uuid references public.shop_ranks(id) on delete set null,
  orden_rank_id uuid references public.shop_ranks(id) on delete set null,
  orden_pinned boolean not null default false,
  last_purchase_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (guest_id, shop_id)
);

create table public.deposit_cards (
  id uuid primary key default gen_random_uuid(),
  guest_id uuid not null references auth.users(id) on delete cascade,
  shop_id text not null,
  balance numeric not null default 0 check (balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (guest_id, shop_id)
);

create table public.loyalty_consumptions (
  id uuid primary key default gen_random_uuid(),
  guest_id uuid not null references auth.users(id) on delete cascade,
  shop_id text not null,
  barista_id uuid references auth.users(id) on delete set null,
  rank_id uuid references public.shop_ranks(id) on delete set null,
  gross_amount numeric not null check (gross_amount > 0),
  beans_redeemed integer not null default 0 check (beans_redeemed >= 0),
  card_amount numeric not null default 0 check (card_amount >= 0),
  cash_amount numeric not null default 0 check (cash_amount >= 0),
  beans_earned integer not null default 0 check (beans_earned >= 0),
  welcome_granted integer not null default 0 check (welcome_granted >= 0),
  created_at timestamptz not null default now(),
  constraint loyalty_consumptions_beans_half_check check (beans_redeemed <= gross_amount / 2),
  constraint loyalty_consumptions_cover_check check (beans_redeemed + card_amount <= gross_amount)
);

create table public.deposit_card_ledger (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.deposit_cards(id) on delete cascade,
  delta numeric not null check (delta <> 0),
  reason text not null check (reason in ('topup', 'spend')),
  consumption_id uuid references public.loyalty_consumptions(id) on delete set null,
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

create or replace function public.loyalty_spend_30d(p_guest_id uuid, p_shop_id text)
returns numeric language sql stable as $$
  select coalesce(sum(gross_amount), 0)
  from public.loyalty_consumptions
  where guest_id = p_guest_id and shop_id = p_shop_id
    and created_at > now() - interval '30 days';
$$;

create or replace function public.loyalty_rank_for_spend(p_shop_id text, p_circuit text, p_spend numeric)
returns uuid language sql stable as $$
  select id from public.shop_ranks
  where shop_id = p_shop_id and circuit = p_circuit and required_spend_30d <= p_spend
  order by rank_order desc limit 1;
$$;

create or replace function public.loyalty_beans_alive(p_guest_id uuid, p_shop_id text)
returns integer language sql stable as $$
  with accruals as (
    select
      bl.created_at,
      bl.created_at - lag(bl.created_at) over (order by bl.created_at) as gap
    from public.beans_ledger bl
    where bl.guest_id = p_guest_id
      and bl.shop_id = p_shop_id
      and bl.delta > 0
  ),
  chain as (
    select
      max(created_at) filter (where gap > interval '60 days') as last_break_at,
      max(created_at) as last_accrual_at
    from accruals
  )
  select case
    when c.last_accrual_at is null or now() - c.last_accrual_at > interval '60 days' then 0
    else coalesce((
      select sum(bl.delta)
      from public.beans_ledger bl
      where bl.guest_id = p_guest_id
        and bl.shop_id = p_shop_id
        and (c.last_break_at is null or bl.created_at >= c.last_break_at)
    ), 0)::integer
  end
  from chain c;
$$;

create or replace function public.loyalty_beans_expire_at(p_guest_id uuid, p_shop_id text)
returns timestamptz language sql stable as $$
  select max(bl.created_at) + interval '60 days'
  from public.beans_ledger bl
  where bl.guest_id = p_guest_id
    and bl.shop_id = p_shop_id
    and bl.delta > 0;
$$;

create or replace function public.loyalty_effective_rank_id(p_guest_id uuid, p_shop_id text, p_circuit text default 'hall')
returns uuid language plpgsql stable as $$
declare
  v_orden uuid;
  v_pinned boolean;
begin
  select orden_rank_id, orden_pinned into v_orden, v_pinned
  from public.guest_shop_statuses
  where guest_id = p_guest_id and shop_id = p_shop_id;
  if v_orden is not null and coalesce(v_pinned, false) then
    return v_orden;
  end if;
  return public.loyalty_rank_for_spend(p_shop_id, p_circuit, public.loyalty_spend_30d(p_guest_id, p_shop_id));
end;
$$;

insert into auth.users (email) values ('idem-barista@example.com'), ('idem-guest@example.com');
insert into public.profiles (id, role, cafe_id, barista_id, email)
select id,
       case when email = 'idem-barista@example.com' then 'barista' else 'enthusiast' end,
       case when email = 'idem-barista@example.com' then 'shop-xo-vsevolozhsk' end,
       case when email = 'idem-barista@example.com' then 'barista-idem' end,
       email
from auth.users;

insert into public.shop_ranks (shop_id, circuit, rank_name, rank_order, color_hex, beans_percent, required_spend_30d)
values ('shop-xo-vsevolozhsk', 'hall', 'Первый глоток', 0, '#4A7442', 2, 0);

grant usage on schema public to anon, authenticated;
grant select on public.profiles to authenticated;
