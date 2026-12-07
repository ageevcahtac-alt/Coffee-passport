-- Харнесс интеграционного прогона миграции 0055 (workflow migration-test,
-- job profile-consent). Минимальный док-миграционный скелет: auth.users с
-- raw_user_meta_data (его у профильного харнесса 0050/0051 нет — 0051
-- метаданные не читает) и public.profiles базового состава. Роли anon/
-- authenticated не нужны: 0055 не трогает гранты.

create schema if not exists auth;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'enthusiast',
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
