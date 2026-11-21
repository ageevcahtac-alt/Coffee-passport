-- Проверки после наката 0053 (partner_profiles). Каждая — DO-блок, падающий
-- raise exception с понятным текстом; identity из auth.users по email.

\echo '== 0053: сид — карточка XO COFFEE Всеволожск создана с is_own = true =='
do $$
declare
  v_own boolean;
begin
  select is_own into v_own
  from public.partner_profiles
  where partner_kind = 'cafe' and partner_ref = 'shop-xo-vsevolozhsk';
  if v_own is distinct from true then
    raise exception 'сид XO: карточки нет или is_own не true: %', v_own;
  end if;
end $$;

\echo '== 0053: CHECK-валидации реквизитов (ИНН 10/12, ОГРН 13/15, счёт 20, БИК 9, корсчёт 20) =='
do $$
begin
  -- ИНН 9 цифр — отказ; 10 — принято (создаёт карточку shop-a); 12 — принято (update).
  begin
    insert into public.partner_profiles (partner_kind, partner_ref, inn) values ('cafe', 'shop-a', '123456789');
    raise exception 'ИНН из 9 цифр принят';
  exception when check_violation then null; end;
  begin
    insert into public.partner_profiles (partner_kind, partner_ref, inn) values ('cafe', 'shop-a', '12345678901');
    raise exception 'ИНН из 11 цифр принят';
  exception when check_violation then null; end;
  insert into public.partner_profiles (partner_kind, partner_ref, inn) values ('cafe', 'shop-a', '1234567890');
  update public.partner_profiles set inn = '123456789012' where partner_kind = 'cafe' and partner_ref = 'shop-a';

  -- legal_form вне списка — отказ.
  begin
    insert into public.partner_profiles (partner_kind, partner_ref, legal_form) values ('cafe', 'shop-b', 'zao');
    raise exception 'legal_form zao принят';
  exception when check_violation then null; end;

  -- Счёт 19 цифр — отказ; 20 — принято (создаёт карточку shop-b).
  begin
    insert into public.partner_profiles (partner_kind, partner_ref, bank_account) values ('cafe', 'shop-b', '4070281012345678901');
    raise exception 'расчётный счёт из 19 цифр принят';
  exception when check_violation then null; end;
  insert into public.partner_profiles (partner_kind, partner_ref, bank_account) values ('cafe', 'shop-b', '40702810123456789012');

  -- БИК 8 цифр — отказ; 9 — принято.
  begin
    update public.partner_profiles set bik = '04452522' where partner_ref = 'shop-b';
    raise exception 'БИК из 8 цифр принят';
  exception when check_violation then null; end;
  update public.partner_profiles set bik = '044525225' where partner_ref = 'shop-b';

  -- ОГРН 12 цифр — отказ; 13 — принято; 15 — принято.
  begin
    update public.partner_profiles set ogrn = '123456789012' where partner_ref = 'shop-b';
    raise exception 'ОГРН из 12 цифр принят';
  exception when check_violation then null; end;
  update public.partner_profiles set ogrn = '1234567890123' where partner_ref = 'shop-b';
  update public.partner_profiles set ogrn = '123456789012345' where partner_ref = 'shop-b';

  -- Корсчёт 21 цифра — отказ; 20 — принято.
  begin
    update public.partner_profiles set corr_account = '301018104000000002256' where partner_ref = 'shop-b';
    raise exception 'корсчёт из 21 цифры принят';
  exception when check_violation then null; end;
  update public.partner_profiles set corr_account = '30101810400000000225' where partner_ref = 'shop-b';
end $$;

\echo '== 0053: одна карточка на партнёра (unique) =='
do $$
begin
  begin
    insert into public.partner_profiles (partner_kind, partner_ref) values ('cafe', 'shop-a');
    raise exception 'дубль (cafe, shop-a) прошёл';
  exception when unique_violation then null; end;
end $$;

\echo '== 0053: partner_ref обязан существовать в каталоге (constraint trigger) =='
do $$
begin
  begin
    insert into public.partner_profiles (partner_kind, partner_ref) values ('cafe', 'shop-zzz');
    raise exception 'карточка на несуществующую кофейню прошла';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.partner_profiles (partner_kind, partner_ref) values ('roastery', 'roaster-zzz');
    raise exception 'карточка на несуществующего обжарщика прошла';
  exception when foreign_key_violation then null; end;
end $$;

\echo '== 0053: is_own меняет только admin; партнёрский INSERT своей карточки — ок =='
do $$
declare
  v_cafe uuid;
  v_roaster uuid;
  v_own_admin uuid;
  v_admin uuid;
begin
  select id into v_cafe from auth.users where email = 'cafe-a@example.com';
  select id into v_roaster from auth.users where email = 'roaster-a@example.com';
  select id into v_own_admin from auth.users where email = 'cafe-own@example.com';
  select id into v_admin from auth.users where email = 'admin@example.com';

  -- Владелица кофейни: обновляет свою карточку, поднять флаг не может.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_cafe)::text, true);
  set role authenticated;
  update public.partner_profiles
  set contact_phone = '+7 900 111-22-33', actual_address = 'СПб, тестовая, 1'
  where partner_kind = 'cafe' and partner_ref = 'shop-a';
  -- Собственное исключение теста помечено 'TESTFAIL:' — если сработало оно,
  -- guard-триггер не сработал и тест обязан упасть (не глотаем свою ошибку).
  begin
    update public.partner_profiles set is_own = true where partner_kind = 'cafe' and partner_ref = 'shop-a';
    raise exception 'TESTFAIL: партнёр сам выставил is_own=true';
  exception when raise_exception then
    if sqlerrm like 'TESTFAIL:%' then raise; end if;
  end;
  set role none;

  -- Владелец обжарщики: СОЗДАЁТ свою карточку (INSERT-путь партнёра).
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_roaster)::text, true);
  set role authenticated;
  insert into public.partner_profiles (partner_kind, partner_ref, legal_name) values ('roastery', 'roaster-a', 'ООО «Обжарка»');
  begin
    update public.partner_profiles set is_own = true where partner_kind = 'roastery' and partner_ref = 'roaster-a';
    raise exception 'TESTFAIL: ростер сам выставил is_own=true';
  exception when raise_exception then
    if sqlerrm like 'TESTFAIL:%' then raise; end if;
  end;
  set role none;

  -- Админ поднимает флаг карточке shop-own — проходит.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin)::text, true);
  set role authenticated;
  insert into public.partner_profiles (partner_kind, partner_ref, is_own) values ('cafe', 'shop-own', true);
  set role none;

  -- Владелец СОБСТВЕННОЙ точки снять флаг не может: партнёру запрещены
  -- ЛЮБЫЕ изменения is_own — ни вверх, ни вниз.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_own_admin)::text, true);
  set role authenticated;
  begin
    update public.partner_profiles set is_own = false where partner_kind = 'cafe' and partner_ref = 'shop-own';
    raise exception 'TESTFAIL: партнёр снял is_own собственной точки';
  exception when raise_exception then
    if sqlerrm like 'TESTFAIL:%' then raise; end if;
  end;
  -- Обычные поля своей карточки править может.
  update public.partner_profiles set contact_person = 'Собственник' where partner_kind = 'cafe' and partner_ref = 'shop-own';
  set role none;
end $$;

\echo '== 0053: RLS — партнёр видит и меняет только свою карточку, бариста/гость — ничего =='
do $$
declare
  v_cafe uuid;
  v_barista uuid;
  v_guest uuid;
  v_admin uuid;
  v_seen integer;
begin
  select id into v_cafe from auth.users where email = 'cafe-a@example.com';
  select id into v_barista from auth.users where email = 'barista-a@example.com';
  select id into v_guest from auth.users where email = 'guest@example.com';
  select id into v_admin from auth.users where email = 'admin@example.com';

  set role authenticated;
  -- Владелец кофейни: видит свою карточку и не видит чужую (shop-b).
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_cafe)::text, true);
  select count(*) into v_seen from public.partner_profiles where partner_kind = 'cafe' and partner_ref = 'shop-a';
  if v_seen <> 1 then raise exception 'владелец не видит свою карточку: %', v_seen; end if;
  select count(*) into v_seen from public.partner_profiles where partner_kind = 'cafe' and partner_ref = 'shop-b';
  if v_seen <> 0 then raise exception 'владелец видит чужую карточку: %', v_seen; end if;

  -- Владелец пытается обновить ЧУЖУЮ карточку — 0 строк (USING отсекает).
  update public.partner_profiles set contact_person = 'Взлом' where partner_kind = 'cafe' and partner_ref = 'shop-b';
  if found then raise exception 'владелец изменил чужую карточку'; end if;

  -- Владелец пытается создать карточку чужой точки (WITH CHECK отсекает).
  -- Отказ RLS или unique-конфликт дубля — оба честный отказ.
  begin
    insert into public.partner_profiles (partner_kind, partner_ref) values ('cafe', 'shop-b');
    raise exception 'владелец создал карточку чужой кофейни';
  exception when insufficient_privilege or unique_violation then null; end;

  -- Бариста и гость: ни одной политики — пусто, записи отказ.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_barista)::text, true);
  select count(*) into v_seen from public.partner_profiles;
  if v_seen <> 0 then raise exception 'бариста увидел карточки: %', v_seen; end if;
  begin
    insert into public.partner_profiles (partner_kind, partner_ref) values ('cafe', 'shop-a');
    raise exception 'бариста создал карточку';
  exception when insufficient_privilege or unique_violation then null; end;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_guest)::text, true);
  select count(*) into v_seen from public.partner_profiles;
  if v_seen <> 0 then raise exception 'гость увидел карточки: %', v_seen; end if;

  -- Админ видит всё (shop-a, shop-b, shop-own, shop-xo-vsevolozhsk из сида, roaster-a).
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin)::text, true);
  select count(*) into v_seen from public.partner_profiles;
  if v_seen <> 5 then raise exception 'админ увидел % карточек вместо 5', v_seen; end if;
  -- И правит любую.
  update public.partner_profiles set contact_position = 'Управляющий' where partner_kind = 'cafe' and partner_ref = 'shop-b';

  -- Прямой delete отозван у authenticated.
  begin
    delete from public.partner_profiles where partner_kind = 'cafe' and partner_ref = 'shop-a';
    raise exception 'delete карточки прошёл у authenticated';
  exception when insufficient_privilege then null; end;
  set role none;
end $$;

\echo '0053 ASSERTIONS PASSED'
