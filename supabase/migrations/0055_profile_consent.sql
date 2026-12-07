-- =========================================================
-- Зеркалирование согласий на обработку ПДн (152-ФЗ) в public.profiles
-- =========================================================
-- signUp кладёт consent_* в raw_user_meta_data (app/auth/actions.ts →
-- lib/auth/consent.ts). Триггер регистрации копирует их в строку профиля —
-- согласие доступно SQL-запросами без чтения auth.users и переживает правки
-- user_metadata из личного кабинета.
--
-- ВАЖНО: тело handle_new_user_profile — это версия 0051 (постоянный
-- 5-значный guest_code с retry на коллизии) ПЛЮС consent_*: функция
-- последний раз переопределялась в 0051, и «чистая» версия согласий
-- затёрла бы генерацию кода. Номер 0055 гарантирует порядок после 0051 и
-- на свежих базах, и на проде.
--
-- Идемпотентно: add column if not exists / create or replace / create
-- trigger if not exists. Триггер (on_auth_user_created_profile) ставит
-- 0050; на свежей базе, где 0050 ещё не было, создаём и его — именно он
-- в проде подписан на эту функцию.
--
-- Накат: штатный workflow db-migrate (боевая БД). Интеграционный прогон
-- (postgres:16, дважды, с проверкой зеркала) — workflow migration-test,
-- job profile-consent (supabase/tests/profileConsent/).
alter table public.profiles
  add column if not exists consent_pd_accepted boolean not null default false,
  add column if not exists consent_pd_at timestamptz,
  add column if not exists consent_notifications boolean not null default false,
  add column if not exists consent_policy_version text;

-- Триггер регистрации (0051 + consent_*): строка profiles, постоянный код
-- гостя (генерация + retry на unique_violation) и копия согласий из
-- raw_user_meta_data. Тело — security definer (как и раньше): строка
-- создаётся в обход RLS независимо от политик.
create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_code text;
  v_attempts integer := 0;
begin
  loop
    v_code := lpad(floor(random() * 100000)::integer::text, 5, '0');
    begin
      insert into public.profiles (
        id, role, email, guest_code,
        consent_pd_accepted, consent_pd_at, consent_notifications, consent_policy_version
      )
      values (
        new.id,
        'enthusiast',
        new.email,
        v_code,
        coalesce((new.raw_user_meta_data ->> 'consent_pd_accepted')::boolean, false),
        nullif(new.raw_user_meta_data ->> 'consent_pd_at', '')::timestamptz,
        coalesce((new.raw_user_meta_data ->> 'consent_notifications')::boolean, false),
        nullif(new.raw_user_meta_data ->> 'consent_policy_version', '')
      )
      on conflict (id) do nothing;
      exit;  -- строка вставлена (или уже существовала) — код лёг с первой попытки
    exception
      when unique_violation then
        -- Коллизия guest_code (гонка регистраций): перегенерация и повтор.
        -- Другой конфликт (не индекс кода) тоже сюда — retry безопасен.
        v_attempts := v_attempts + 1;
        if v_attempts >= 100 then
          insert into public.profiles (
            id, role, email,
            consent_pd_accepted, consent_pd_at, consent_notifications, consent_policy_version
          )
          values (
            new.id,
            'enthusiast',
            new.email,
            coalesce((new.raw_user_meta_data ->> 'consent_pd_accepted')::boolean, false),
            nullif(new.raw_user_meta_data ->> 'consent_pd_at', '')::timestamptz,
            coalesce((new.raw_user_meta_data ->> 'consent_notifications')::boolean, false),
            nullif(new.raw_user_meta_data ->> 'consent_policy_version', '')
          )
          on conflict (id) do nothing;
          exit;  -- 100 коллизий подряд: строка важнее кода
        end if;
    end;
  end loop;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_new_user_profile();

-- Проверка после наката:
--   select email, guest_code, consent_pd_accepted, consent_notifications,
--          consent_policy_version
--     from public.profiles order by created_at desc limit 5;
--   -- у свежих регистраций: код \d{5} и заполненные consent_*
