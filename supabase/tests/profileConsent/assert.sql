-- Проверка зеркала согласий: consent_* из raw_user_meta_data лежат в строке
-- profiles, guest_code (логика 0051) не потерян. Файл намеренно rerunnable:
-- адреса уникальны на прогон (gen_random_uuid), workflow гоняет его и после
-- первого наката, и после повторного.

\echo '== consent_* зеркалируются в profiles, guest_code (0051) жив =='
do $$
declare
  v_on text := 'consent-on-' || gen_random_uuid() || '@example.com';
  v_off text := 'consent-off-' || gen_random_uuid() || '@example.com';
  v_none text := 'consent-none-' || gen_random_uuid() || '@example.com';
begin
  insert into auth.users (email, raw_user_meta_data) values
    (v_on, '{"consent_pd_accepted": true, "consent_pd_at": "2026-12-07T10:00:00.000Z", "consent_notifications": true, "consent_policy_version": "2026-12-07"}'::jsonb),
    (v_off, '{"consent_pd_accepted": true, "consent_pd_at": "2026-12-07T10:05:00.000Z", "consent_notifications": false, "consent_policy_version": "2026-12-07"}'::jsonb);

  if not exists (
    select 1 from public.profiles
    where email = v_on
      and guest_code ~ '^\d{5}$'
      and consent_pd_accepted is true
      and consent_notifications is true
      and consent_policy_version = '2026-12-07'
      and consent_pd_at = '2026-12-07T10:00:00+00'::timestamptz
  ) then
    raise exception 'consent-on: согласие или guest_code не зеркалированы';
  end if;

  if not exists (
    select 1 from public.profiles
    where email = v_off
      and guest_code ~ '^\d{5}$'
      and consent_pd_accepted is true
      and consent_notifications is false
      and consent_policy_version = '2026-12-07'
      and consent_pd_at = '2026-12-07T10:05:00+00'::timestamptz
  ) then
    raise exception 'consent-off: consent_notifications должен быть false';
  end if;

  -- Регистрация без consent-метаданных (smoke-проверки SMTP, demo-аккаунты,
  -- прямой signup через Auth API мимо формы): профиль создаётся, флаги по
  -- умолчанию false, код гостя выдан.
  insert into auth.users (email) values (v_none);
  if not exists (
    select 1 from public.profiles
    where email = v_none
      and guest_code ~ '^\d{5}$'
      and consent_pd_accepted is false
      and consent_notifications is false
      and consent_policy_version is null
  ) then
    raise exception 'consent-none: дефолты (false/NULL) или guest_code нарушены';
  end if;

  -- Кривая metadata не должна ронять регистрацию: не-ISO дата и не-boolean
  -- тихо падают в NULL/false (Codex review, round 1 — finding 2).
  declare
    v_bad text := 'consent-bad-' || gen_random_uuid() || '@example.com';
  begin
    insert into auth.users (email, raw_user_meta_data) values
      (v_bad, '{"consent_pd_accepted": "yes", "consent_pd_at": "not-a-date", "consent_notifications": 123, "consent_policy_version": 42}'::jsonb);
    if not exists (
      select 1 from public.profiles
      where email = v_bad
        and guest_code ~ '^\d{5}$'
        and consent_pd_accepted is false
        and consent_pd_at is null
        and consent_notifications is false
        and consent_policy_version = '42'
    ) then
      raise exception 'consent-bad: кривая metadata сломала триггер или дефолты неверны';
    end if;
  end;

  -- Приватность аудит-колонок (Codex review, round 1 — finding 3):
  -- табличный SELECT у authenticated остался (как в проде после 0050),
  -- а consent_* через PostgREST не читаются.
  set local role authenticated;
  perform 1 from public.profiles limit 1;
  begin
    execute 'select consent_pd_accepted from public.profiles limit 1';
    raise exception 'привилегии: consent_pd_accepted читается authenticated — revoke не сработал';
  exception
    when insufficient_privilege then null;
  end;
  reset role;
end $$;

\echo 'CONSENT MIRROR PASSED'
