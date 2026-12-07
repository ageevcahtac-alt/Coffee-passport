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
-- Значения metadata не доверяем: не-ISO дата/не-boolean не должны ронять
-- регистрацию (Codex review, round 1) — извлечение только через тотальные
-- выражения и _consent_ts с exception-фолбэком. consent_pd_accepted=false
-- означает «согласие не зафиксировано» (прямой signup через Auth API вне
-- формы) — enforcement на уровне приложения, не БД.
--
-- Приватность: consent_* — аудит-колонки, доступные через PostgREST ровно в тех
-- же случаях, что и остальные колонки profiles (своя строка — политика 0047,
-- staff к гостям — 0013; табличный SELECT у authenticated от 0050). Закрыть
-- только их не вышло бы: column-level revoke поверх табличного гранта —
-- no-op (в Postgres нет deny-ACL) — подробности в комментарии ниже перед
-- блоком привилегий. Приложение эти колонки не читает; сервис-роль и
-- security definer-триггер видят всё. Сами значения — декларация клиента
-- (как и любое поле формы): подтверждением факта согласия служит запись,
-- а не защита от crafted-клиента.
--
-- Идемпотентно: add column if not exists / create or replace / drop+create
-- trigger / revoke (no-op при повторе).
--
-- Накат: штатный workflow db-migrate (боевая БД). Интеграционный прогон
-- (postgres:16, дважды, с проверкой зеркала и прав) — workflow
-- migration-test, job profile-consent (supabase/tests/profileConsent/).
alter table public.profiles
  add column if not exists consent_pd_accepted boolean not null default false,
  add column if not exists consent_pd_at timestamptz,
  add column if not exists consent_notifications boolean not null default false,
  add column if not exists consent_policy_version text;

-- Безопасный cast текста в timestamptz: не-ISO значение → NULL, а не ошибка
-- триггера (иначе кривой metadata откатывала бы создание пользователя).
create or replace function public._consent_ts(value text)
returns timestamptz
language plpgsql
immutable
as $$
begin
  if value is null or btrim(value) = '' then
    return null;
  end if;
  return value::timestamptz;
exception
  when others then
    return null;
end;
$$;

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
        -- jsonb NULL или отсутствие ключа дают NULL, а не false —
        -- NOT NULL колонка требует coalesce (CI job profile-consent).
        coalesce((new.raw_user_meta_data ->> 'consent_pd_accepted') = 'true', false),
        public._consent_ts(new.raw_user_meta_data ->> 'consent_pd_at'),
        coalesce((new.raw_user_meta_data ->> 'consent_notifications') = 'true', false),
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
            coalesce((new.raw_user_meta_data ->> 'consent_pd_accepted') = 'true', false),
            public._consent_ts(new.raw_user_meta_data ->> 'consent_pd_at'),
            coalesce((new.raw_user_meta_data ->> 'consent_notifications') = 'true', false),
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

-- Приватность consent_* (Codex review, round 1 — finding 3): отзыв колонок
-- column-level revoke НЕ работает поверх табличного гранта 0050 — в Postgres
-- нет deny-ACL, эффективная привилегия = объединение грантов, и табличный
-- SELECT покрывает все колонки. Реальный доступ сейчас: пользователь читает
-- СВОЮ строку (политика 0047 — нормально) и staff читает профили гостей
-- (политика 0013 — те же строки, что и display_name/email; флаги согласия
-- не добавляют чувствительности). Полное закрытие колонок = отзыв табличного
-- SELECT у authenticated + whitelist-грант по колонкам (инвазивно, ломает
-- дефолтную видимость будущих колонок) — отдельное решение владельца.

-- Проверка после наката:
--   select email, guest_code, consent_pd_accepted, consent_notifications,
--          consent_policy_version
--     from public.profiles order by created_at desc limit 5;
--   -- у свежих регистраций: код \d{5} и заполненные consent_*
