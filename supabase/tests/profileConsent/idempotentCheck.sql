-- Проверка идемпотентности: workflow накатил 0055 ПОВТОРНО после снапшота
-- public._consent_before_reapply — коды гостей не должны были ротироваться,
-- зеркало согласий не должно было измениться.

\echo '== идемпотентность: повторный накат 0055 ничего не меняет =='
do $$
declare
  v_changed integer;
begin
  select count(*) into v_changed
  from public.profiles p
  join public._consent_before_reapply b on b.id = p.id
  where p.guest_code is distinct from b.guest_code
     or p.consent_pd_accepted is distinct from b.consent_pd_accepted
     or p.consent_pd_at is distinct from b.consent_pd_at
     or p.consent_notifications is distinct from b.consent_notifications
     or p.consent_policy_version is distinct from b.consent_policy_version;
  if v_changed <> 0 then
    raise exception 'идемпотентность: % строк profiles изменились при повторе', v_changed;
  end if;
end $$;

\echo 'IDEMPOTENCY PASSED'
