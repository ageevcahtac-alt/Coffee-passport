-- =========================================================
-- 0057_prelaunch_cleanup.sql — предзапусковая чистка ДАННЫХ (без DDL)
-- =========================================================
-- Готовим боевую базу к запуску лояльности. Все объекты чистки точно
-- идентифицированы read-only разведкой (workflow db-recon, артефакт
-- «db-recon-report» у владельца; supabase/recon/db-recon.sql). Работаем
-- строго по её спискам — ничего не додумываем и не расширяем.
--
-- Разделы:
--   A. Сиротские чекины «двух других кофеен» — ровно 5 штук
--      (3 на shop-a-spb + 2 на shop-b-peterhof). Сначала replies
--      (структура checkin_replies проверяется интроспекцией
--      information_schema — имя FK-колонки на checkins заранее не
--      фиксируем), затем сами чекины.
--   B. Пастельная шкала цветов рангов пилотной кофейни — ТОЛЬКО color_hex
--      по rank_order (shop_id='shop-xo-vsevolozhsk', circuit='hall',
--      ровно 7 строк). Пороги required_spend_30d, beans_percent и
--      rank_name НЕ меняются.
--   C. 4 тестовых лота TEST FLOW (по public_id) и их записи меню: сначала
--      cafe_menu_entries, затем прочие зависимости, найденные интроспекцией
--      FK/текстовых ссылок (lot_notification_reads и т.п.), затем сами
--      лоты. Гард: удалять лот только если name LIKE 'TEST FLOW%' —
--      иначе строка пропускается с предупреждением в вывод.
--   D. 9 тестовых гостевых учёток (строго по UUID) с зависимостями в
--      порядке: notification_preferences → shop_mute_preferences →
--      user_taste_profiles → guest_shop_statuses → beans_ledger →
--      loyalty_consumptions → deposit_card_ledger → deposit_cards →
--      checkin_replies → checkins → прочее найденное интроспекцией FK на
--      auth.users → profiles → auth.users.
--   E. brand_color пилотной кофейни: '#E4695E' для slug
--      'shop-xo-vsevolozhsk' (колонки is_active в таблице нет — на неё не
--      ссылаемся).
--
-- Гарантии:
--   * ТОЛЬКО данные: DDL нет, схема/код/деплой/workflows не затрагиваются.
--   * Транзакционность: миграция применяется под psql -1 (workflow
--     db-migrate) — любой гард, выбросивший исключение, откатывает всё
--     целиком (СТОП → откат → разбор по отчёту разведки).
--   * Идемпотентность: повторный прогон зелёный и меняет 0 строк. Гард
--     каждого раздела: целевые строки есть → строгие проверки и работа;
--     целевых строк 0 → раздел пропускается с NOTICE.
--   * Гарды — предварительные SELECT + условные DO-блоки, НЕ слепые DELETE.
--   * Email в выводе маскируется:
--     left(email,2)||'***@'||split_part(email,'@',2) (репозиторий публичный).
--
-- НЕ ТРОГАЕТ: пилотную кофейню (кроме brand_color в E и цветов рангов в B),
-- лоты Ethiopia Guji / Ethiopia Yirgacheffe / Kenya Nyeri / Colombia Huila
-- и их menu entries, ВСЕ staff-учётки (barista, cafe_admin, roaster_admin,
-- admin), батч loyalty_test_seeds 'owner-xocoffee-2026-11-11' и все его
-- данные, реальных пользователей.
--
-- Применение: workflow db-migrate (ручной запуск владельцем после ревью,
-- бэкап делает workflow) — см. CLAUDE.md. На PROD сама не применяется.
-- =========================================================

-- ============================================================================
-- РАЗДЕЛ A. Сиротские чекины shop-a-spb / shop-b-peterhof (3+2 = 5)
-- ============================================================================

select '=== A. Сиротские чекины shop-a-spb / shop-b-peterhof ===' as section;

-- A.0 пред-SELECT: список целевых чекинов (владелец — в маске)
select c.id, c.coffee_shop_id, c.created_at,
       left(u.email, 2) || '***@' || split_part(u.email, '@', 2) as owner_email_masked
from public.checkins c
left join auth.users u on u.id = c.owner_user_id
where c.coffee_shop_id in ('shop-a-spb', 'shop-b-peterhof')
order by c.coffee_shop_id, c.created_at, c.id;

-- A.1 интроспекция FK checkin_replies → checkins (имя колонки не фиксируем;
--     delete_rule показывает факт каскада — опираемся на него, но replies
--     всё равно удаляем первыми явно)
select tc.table_name as referencing_table,
       kcu.column_name as fk_column,
       rc.delete_rule
from information_schema.table_constraints tc
join information_schema.key_column_usage kcu
  on tc.constraint_schema = kcu.constraint_schema
 and tc.constraint_name = kcu.constraint_name
join information_schema.referential_constraints rc
  on tc.constraint_schema = rc.constraint_schema
 and tc.constraint_name = rc.constraint_name
join information_schema.constraint_column_usage ccu
  on rc.unique_constraint_schema = ccu.constraint_schema
 and rc.unique_constraint_name = ccu.constraint_name
where tc.constraint_type = 'FOREIGN KEY'
  and tc.table_schema = 'public'
  and tc.table_name = 'checkin_replies'
  and ccu.table_schema = 'public'
  and ccu.table_name = 'checkins';

do $$
declare
  v_count integer;
  v_fk_col text;
  v_n bigint;
begin
  select count(*) into v_count
  from public.checkins
  where coffee_shop_id in ('shop-a-spb', 'shop-b-peterhof');

  if v_count = 0 then
    raise notice 'A: чекинов на shop-a-spb/shop-b-peterhof не найдено — раздел пропускается (повторный прогон / уже чисто)';
    return;
  end if;

  if v_count <> 5 then
    raise exception 'A: СТОП — по разведке ожидалось ровно 5 сиротских чекинов (3 на shop-a-spb + 2 на shop-b-peterhof), найдено % — откат, сверить с отчётом разведки', v_count;
  end if;

  -- Распределение по кофейням тоже фиксировано разведкой: 3+2, не просто 5.
  if (select count(*) from public.checkins where coffee_shop_id = 'shop-a-spb') <> 3
     or (select count(*) from public.checkins where coffee_shop_id = 'shop-b-peterhof') <> 2 then
    raise exception 'A: СТОП — распределение сиротских чекинов не 3+2 (shop-a-spb=%, shop-b-peterhof=%) — откат, сверить с разведкой',
      (select count(*) from public.checkins where coffee_shop_id = 'shop-a-spb'),
      (select count(*) from public.checkins where coffee_shop_id = 'shop-b-peterhof');
  end if;

  -- Имя FK-колонки на checkins заранее неизвестно — берём интроспекцией.
  select kcu.column_name into v_fk_col
  from information_schema.table_constraints tc
  join information_schema.key_column_usage kcu
    on tc.constraint_schema = kcu.constraint_schema
   and tc.constraint_name = kcu.constraint_name
  join information_schema.referential_constraints rc
    on tc.constraint_schema = rc.constraint_schema
   and tc.constraint_name = rc.constraint_name
  join information_schema.constraint_column_usage ccu
    on rc.unique_constraint_schema = ccu.constraint_schema
   and rc.unique_constraint_name = ccu.constraint_name
  where tc.constraint_type = 'FOREIGN KEY'
    and tc.table_schema = 'public'
    and tc.table_name = 'checkin_replies'
    and ccu.table_schema = 'public'
    and ccu.table_name = 'checkins'
  limit 1;

  if v_fk_col is not null then
    execute format(
      'delete from public.checkin_replies where %I in (select id from public.checkins where coffee_shop_id in (''shop-a-spb'', ''shop-b-peterhof''))',
      v_fk_col
    );
    get diagnostics v_n = row_count;
    raise notice 'A: checkin_replies удалены первыми (колонка «%», найдена интроспекцией; удалено строк: %)', v_fk_col, v_n;
  else
    raise notice 'A: FK checkin_replies→checkins не найден интроспекцией (таблица отсутствует/дрейф схемы) — replies пропускаем; удаление чекинов опирается на delete_rule из A.1';
  end if;

  delete from public.checkins
  where coffee_shop_id in ('shop-a-spb', 'shop-b-peterhof');
  get diagnostics v_n = row_count;
  raise notice 'A: checkins удалено: % (ожидалось 5)', v_n;
end $$;

-- A.9 пост-SELECT: остаток (ожидается 0)
select count(*) as a_checkins_orphan_left
from public.checkins
where coffee_shop_id in ('shop-a-spb', 'shop-b-peterhof');

-- ============================================================================
-- РАЗДЕЛ B. Пастельная шкала цветов рангов пилотной кофейни (только color_hex)
-- ============================================================================

select '=== B. Пастельная шкала цветов рангов (shop-xo-vsevolozhsk, hall) ===' as section;

-- B.0 пред-SELECT «до» (ожидается ровно 7 строк)
select rank_order, rank_name, beans_percent, required_spend_30d, color_hex as color_before
from public.shop_ranks
where shop_id = 'shop-xo-vsevolozhsk' and circuit = 'hall'
order by rank_order;

do $$
declare
  v_count integer;
  v_n bigint;
begin
  select count(*) into v_count
  from public.shop_ranks
  where shop_id = 'shop-xo-vsevolozhsk' and circuit = 'hall';

  if v_count = 0 then
    raise notice 'B: рангов пилотной кофейни (hall) не найдено — раздел пропускается';
    return;
  end if;

  if v_count <> 7 then
    raise exception 'B: СТОП — по разведке ожидалось ровно 7 рангов (shop-xo-vsevolozhsk, hall), найдено % — откат', v_count;
  end if;

  if exists (
    select 1 from generate_series(0, 6) as s(rank_order)
    where not exists (
      select 1 from public.shop_ranks
      where shop_id = 'shop-xo-vsevolozhsk' and circuit = 'hall' and rank_order = s.rank_order
    )
  ) then
    raise exception 'B: СТОП — на месте не все rank_order 0..6 — откат, сверить с разведкой';
  end if;

  update public.shop_ranks
  set color_hex = case rank_order
        when 0 then '#C3D6B4'
        when 1 then '#A8C3A0'
        when 2 then '#8FB08B'
        when 3 then '#7FC9C2'
        when 4 then '#5FBDB6'
        when 5 then '#EE9B8E'
        when 6 then '#E4695E'
      end,
      updated_at = now()
  where shop_id = 'shop-xo-vsevolozhsk'
    and circuit = 'hall'
    and color_hex is distinct from case rank_order
        when 0 then '#C3D6B4'
        when 1 then '#A8C3A0'
        when 2 then '#8FB08B'
        when 3 then '#7FC9C2'
        when 4 then '#5FBDB6'
        when 5 then '#EE9B8E'
        when 6 then '#E4695E'
      end;
  get diagnostics v_n = row_count;
  raise notice 'B: color_hex обновлён у % строк(и) (0 — шкала уже пастельная, повторный прогон)', v_n;
end $$;

-- B.9 пост-SELECT «после» (ожидается 7 строк с новыми цветами; пороги/проценты/имена прежние)
select rank_order, rank_name, beans_percent, required_spend_30d, color_hex as color_after
from public.shop_ranks
where shop_id = 'shop-xo-vsevolozhsk' and circuit = 'hall'
order by rank_order;

-- ============================================================================
-- РАЗДЕЛ C. Тестовые лоты TEST FLOW (4 шт) и их записи меню
-- ============================================================================

select '=== C. Тестовые лоты TEST FLOW (4 шт) и их зависимости ===' as section;

-- C.0 пред-SELECT: сами лоты (ожидается 4 строки)
select public_id, name, status
from public.lots
where public_id in ('LOT-XO-COL-001', 'LOT-XO-ETH-002', 'LOT-XO-ETH-003', 'LOT-XO-ETH-004')
order by public_id;

-- C.1 пред-SELECT: записи меню на эти лоты (текст lot_id ИЛИ uuid-колонка
--     lot_ref, если она есть — читается через to_jsonb, чтобы дрейф колонки
--     не обрывал SELECT)
select cme.id, cme.coffee_shop_id, cme.lot_id, (to_jsonb(cme) ->> 'lot_ref') as lot_ref
from public.cafe_menu_entries cme
where cme.lot_id in ('LOT-XO-COL-001', 'LOT-XO-ETH-002', 'LOT-XO-ETH-003', 'LOT-XO-ETH-004')
   or (to_jsonb(cme) ->> 'lot_ref')::uuid in (
        select id from public.lots
        where public_id in ('LOT-XO-COL-001', 'LOT-XO-ETH-002', 'LOT-XO-ETH-003', 'LOT-XO-ETH-004')
      )
order by cme.id;

-- C.2 интроспекция: все FK на public.lots (для отчёта; delete_rule показывает
--     факты каскадов — SET NULL обнулятся сами, RESTRICT чистим руками)
select tc.table_schema || '.' || tc.table_name as referencing_table,
       kcu.column_name as fk_column,
       rc.delete_rule
from information_schema.table_constraints tc
join information_schema.key_column_usage kcu
  on tc.constraint_schema = kcu.constraint_schema
 and tc.constraint_name = kcu.constraint_name
join information_schema.referential_constraints rc
  on tc.constraint_schema = rc.constraint_schema
 and tc.constraint_name = rc.constraint_name
join information_schema.constraint_column_usage ccu
  on rc.unique_constraint_schema = ccu.constraint_schema
 and rc.unique_constraint_name = ccu.constraint_name
where tc.constraint_type = 'FOREIGN KEY'
  and tc.table_schema = 'public'
  and ccu.table_schema = 'public'
  and ccu.table_name = 'lots'
order by referencing_table, fk_column;

do $$
declare
  v_ids uuid[];
  v_pids text[];
  v_lot record;
  v_n bigint;
  v_left bigint;
  v_pass integer;
  v_tbl text;
begin
  select array_agg(l.id order by l.public_id), array_agg(l.public_id order by l.public_id)
    into v_ids, v_pids
  from public.lots l
  where l.public_id in ('LOT-XO-COL-001', 'LOT-XO-ETH-002', 'LOT-XO-ETH-003', 'LOT-XO-ETH-004');

  if v_ids is null then
    raise notice 'C: лоты TEST FLOW не найдены — раздел пропускается (повторный прогон / уже чисто)';
    return;
  end if;

  -- Гард имён: удаляем только строки с name LIKE 'TEST FLOW%'; несовпавшие
  -- пропускаем с предупреждением в выводе.
  for v_lot in
    select l.id, l.public_id, l.name
    from public.lots l
    where l.id = any(v_ids)
    order by l.public_id
  loop
    if v_lot.name not like 'TEST FLOW%' then
      raise warning 'C: ГАРД — лот % имеет имя «%» (не LIKE ''TEST FLOW%%'') — строка ПРОПУЩЕНА, удаление отменено для неё', v_lot.public_id, v_lot.name;
      v_ids := array_remove(v_ids, v_lot.id);
      v_pids := array_remove(v_pids, v_lot.public_id);
    end if;
  end loop;

  if v_ids is null or array_length(v_ids, 1) is null then
    raise notice 'C: после гарда имён не осталось подходящих лотов — раздел пропускается';
    return;
  end if;

  -- 1) cafe_menu_entries: текстовая ссылка lot_id + uuid-колонка lot_ref
  --    (удаляется, только если колонка существует — интроспекция).
  delete from public.cafe_menu_entries where lot_id = any(v_pids);
  get diagnostics v_n = row_count;
  raise notice 'C: cafe_menu_entries удалено по текстовому lot_id: % (по разведке ожидалась 1 запись — TEST FLOW C)', v_n;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'cafe_menu_entries' and column_name = 'lot_ref'
  ) then
    execute 'delete from public.cafe_menu_entries where lot_ref = any($1)' using v_ids;
    get diagnostics v_n = row_count;
    raise notice 'C: cafe_menu_entries удалено по lot_ref (uuid): %', v_n;
  end if;

  -- 2) lot_notification_reads — текстовая ссылка lot_id (таблица известна
  --    разведкой; удаляем, только если существует).
  if to_regclass('public.lot_notification_reads') is not null then
    execute 'delete from public.lot_notification_reads where lot_id = any($1)' using v_pids;
    get diagnostics v_n = row_count;
    raise notice 'C: lot_notification_reads удалено: %', v_n;
  else
    raise notice 'C: lot_notification_reads не существует — пропуск';
  end if;

  -- 3) Жёсткие FK (RESTRICT / NO ACTION) на lots — таблицы и колонки находим
  --    интроспекцией (reference_roast_profiles / roast_batches /
  --    reference_taste_profiles и прочие найденные). Два прохода: дочерние
  --    таблицы сортируются по имени DESC (roast_batches раньше
  --    reference_*), второй проход добирает родителей, отпущенных детьми.
  for v_pass in 1..2 loop
    for v_lot in
      select tc.table_name, kcu.column_name
      from information_schema.table_constraints tc
      join information_schema.key_column_usage kcu
        on tc.constraint_schema = kcu.constraint_schema
       and tc.constraint_name = kcu.constraint_name
      join information_schema.referential_constraints rc
        on tc.constraint_schema = rc.constraint_schema
       and tc.constraint_name = rc.constraint_name
      join information_schema.constraint_column_usage ccu
        on rc.unique_constraint_schema = ccu.constraint_schema
       and rc.unique_constraint_name = ccu.constraint_name
      where tc.constraint_type = 'FOREIGN KEY'
        and tc.table_schema = 'public'
        and ccu.table_schema = 'public'
        and ccu.table_name = 'lots'
        and rc.delete_rule in ('RESTRICT', 'NO ACTION')
        and (select count(*)
               from information_schema.key_column_usage k2
              where k2.constraint_schema = tc.constraint_schema
                and k2.constraint_name = tc.constraint_name) = 1
      order by tc.table_name desc
    loop
      execute format('delete from public.%I where %I = any($1)', v_lot.table_name, v_lot.column_name)
        using v_ids;
      get diagnostics v_n = row_count;
      if v_n > 0 then
        raise notice 'C: %.% (RESTRICT) — удалено строк: % (проход %)', v_lot.table_name, v_lot.column_name, v_n, v_pass;
      end if;
    end loop;
  end loop;

  -- 4) Финальный гард: не осталось ли строк за RESTRICT-FK — иначе удаление
  --    лотов упало бы сырым constraint-ом; так сообщение понятнее.
  for v_lot in
    select tc.table_name, kcu.column_name
    from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu
      on tc.constraint_schema = kcu.constraint_schema
     and tc.constraint_name = kcu.constraint_name
    join information_schema.referential_constraints rc
      on tc.constraint_schema = rc.constraint_schema
     and tc.constraint_name = rc.constraint_name
    join information_schema.constraint_column_usage ccu
      on rc.unique_constraint_schema = ccu.constraint_schema
     and rc.unique_constraint_name = ccu.constraint_name
    where tc.constraint_type = 'FOREIGN KEY'
      and tc.table_schema = 'public'
      and ccu.table_schema = 'public'
      and ccu.table_name = 'lots'
      and rc.delete_rule in ('RESTRICT', 'NO ACTION')
      and (select count(*)
             from information_schema.key_column_usage k2
            where k2.constraint_schema = tc.constraint_schema
              and k2.constraint_name = tc.constraint_name) = 1
    order by tc.table_name desc
  loop
    execute format('select count(*) from public.%I where %I = any($1)', v_lot.table_name, v_lot.column_name)
      into v_left using v_ids;
    if v_left > 0 then
      raise exception 'C: СТОП — после чистки зависимостей в public.%.% осталось % строк, ссылающихся на лоты TEST FLOW — откат, разобрать вручную', v_lot.table_name, v_lot.column_name, v_left;
    end if;
  end loop;

  -- 5) Сами лоты. FK с ON DELETE SET NULL (checkins.lot_ref,
  --    recipes.lot_ref, cafe_menu_entries.lot_ref) база обнулит сама;
  --    с CASCADE — удалятся вместе с лотами.
  delete from public.lots where id = any(v_ids);
  get diagnostics v_n = row_count;
  raise notice 'C: lots удалено: %', v_n;

  -- Информационно: оставшиеся текстовые ссылки lot_id на удалённые лоты
  -- (чекины/рецепты хранят текстовый lot_id без FK — дрейфить не мешают,
  -- но владелец должен увидеть полную картину в логе).
  foreach v_tbl in array array['cafe_menu_entries', 'lot_notification_reads', 'checkins', 'recipes'] loop
    if to_regclass('public.' || v_tbl) is not null then
      execute format('select count(*) from public.%I where lot_id = any($1)', v_tbl) into v_left using v_pids;
      raise notice 'C: текстовых ссылок lot_id в % на удалённые лоты: %', v_tbl, v_left;
    end if;
  end loop;
end $$;

-- C.9 пост-SELECT: лоты и их menu entries ушли, живые лоты на месте
select public_id, name
from public.lots
where public_id in ('LOT-XO-COL-001', 'LOT-XO-ETH-002', 'LOT-XO-ETH-003', 'LOT-XO-ETH-004')
order by public_id;

select count(*) as c_menu_entries_test_flow_left
from public.cafe_menu_entries
where lot_id in ('LOT-XO-COL-001', 'LOT-XO-ETH-002', 'LOT-XO-ETH-003', 'LOT-XO-ETH-004');

select public_id, name
from public.lots
where public_id in ('LOT-XO-ETH-001', 'LOT-XO-COL-004', 'LOT-NS-ETH-003', 'LOT-NS-KEN-002')
order by public_id;

-- ============================================================================
-- РАЗДЕЛ D. Тестовые гостевые учётки (9 UUID) с зависимостями
-- ============================================================================

select '=== D. Тестовые гостевые учётки (9 UUID) ===' as section;

-- D.0 пред-SELECT: целевые учётки + поля гарда (email в маске)
with target(id) as (
  values
    ('0d5e3ba9-4e1f-47fa-89dc-e5a4fef32940'::uuid),
    ('efd3cfa0-d31c-4dc2-830e-d016a6942215'::uuid),
    ('e53d1528-754d-4f38-97bc-4714bf387138'::uuid),
    ('9c1ca155-788f-4efd-a290-bda5f41677f3'::uuid),
    ('5436b9ed-4f51-4ea2-be58-17deba7eeab4'::uuid),
    ('fa92d3e8-3a7e-47b1-a80e-9fe89ecc8dea'::uuid),
    ('311cfb63-6c7a-4487-a42b-fabcc30efedd'::uuid),
    ('903ae741-c15a-4873-bc1b-1c1565135207'::uuid),
    ('2c012ffb-ea3e-407e-b3cf-f1ea0e2f2ed0'::uuid)
)
select u.id,
       left(u.email, 2) || '***@' || split_part(u.email, '@', 2) as email_masked,
       p.role,
       coalesce(bl.beans_sum, 0)      as beans_sum,
       coalesce(lc.orders_count, 0)   as orders_count
from target t
join auth.users u on u.id = t.id
left join public.profiles p on p.id = u.id
left join lateral (select sum(b.delta) as beans_sum from public.beans_ledger b where b.guest_id = u.id) bl on true
left join lateral (select count(*) as orders_count from public.loyalty_consumptions lc where lc.guest_id = u.id) lc on true
order by u.email;

-- D.1 интроспекция: все FK на auth.users (для отчёта — факты каскадов)
select tc.table_schema || '.' || tc.table_name as referencing_table,
       kcu.column_name as fk_column,
       rc.delete_rule
from information_schema.table_constraints tc
join information_schema.key_column_usage kcu
  on tc.constraint_schema = kcu.constraint_schema
 and tc.constraint_name = kcu.constraint_name
join information_schema.referential_constraints rc
  on tc.constraint_schema = rc.constraint_schema
 and tc.constraint_name = rc.constraint_name
join information_schema.constraint_column_usage ccu
  on rc.unique_constraint_schema = ccu.constraint_schema
 and rc.unique_constraint_name = ccu.constraint_name
where tc.constraint_type = 'FOREIGN KEY'
  and tc.table_schema in ('public', 'auth')
  and ccu.table_schema = 'auth'
  and ccu.table_name = 'users'
order by referencing_table, fk_column;

do $$
declare
  v_ids uuid[] := array[
    '0d5e3ba9-4e1f-47fa-89dc-e5a4fef32940',
    'efd3cfa0-d31c-4dc2-830e-d016a6942215',
    'e53d1528-754d-4f38-97bc-4714bf387138',
    '9c1ca155-788f-4efd-a290-bda5f41677f3',
    '5436b9ed-4f51-4ea2-be58-17deba7eeab4',
    'fa92d3e8-3a7e-47b1-a80e-9fe89ecc8dea',
    '311cfb63-6c7a-4487-a42b-fabcc30efedd',
    '903ae741-c15a-4873-bc1b-1c1565135207',
    '2c012ffb-ea3e-407e-b3cf-f1ea0e2f2ed0'
  ]::uuid[];
  v_count integer;
  v_n bigint;
  v_left bigint;
  v_fk_col text;
  v_dep record;
begin
  select count(*) into v_count from auth.users where id = any(v_ids);

  if v_count = 0 then
    raise notice 'D: целевые учётки не найдены — раздел пропускается (повторный прогон / уже чисто)';
    return;
  end if;

  if v_count <> 9 then
    raise exception 'D: СТОП — по разведке ожидалось ровно 9 тестовых учёток, найдено % — откат, сверить список UUID с разведкой', v_count;
  end if;

  select count(*) into v_count
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = any(v_ids)
    and p.role is distinct from 'enthusiast';
  if v_count > 0 then
    raise exception 'D: СТОП — % из 9 учёток без profiles или с ролью != ''enthusiast'' (staff/реальные под удаление не подпадают) — откат', v_count;
  end if;

  if exists (
    select 1 from public.beans_ledger b
    where b.guest_id = any(v_ids)
    group by b.guest_id
    having sum(b.delta) <> 0
  ) then
    raise exception 'D: СТОП — у части целевых учёток ненулевой баланс зёрен (beans_ledger) — откат, сверить с разведкой';
  end if;

  if exists (select 1 from public.loyalty_consumptions c where c.guest_id = any(v_ids)) then
    raise exception 'D: СТОП — у части целевых учёток есть заказы (loyalty_consumptions) — откат, сверить с разведкой';
  end if;

  -- Удаление зависимостей в фиксированном порядке разведки.
  delete from public.notification_preferences where user_id = any(v_ids);
  get diagnostics v_n = row_count;
  raise notice 'D: notification_preferences −%', v_n;

  delete from public.shop_mute_preferences where guest_id = any(v_ids);
  get diagnostics v_n = row_count;
  raise notice 'D: shop_mute_preferences −%', v_n;

  if to_regclass('public.user_taste_profiles') is not null then
    execute 'delete from public.user_taste_profiles where user_id = any($1)' using v_ids;
    get diagnostics v_n = row_count;
    raise notice 'D: user_taste_profiles −%', v_n;
  end if;

  delete from public.guest_shop_statuses where guest_id = any(v_ids);
  get diagnostics v_n = row_count;
  raise notice 'D: guest_shop_statuses −%', v_n;

  delete from public.beans_ledger where guest_id = any(v_ids);
  get diagnostics v_n = row_count;
  raise notice 'D: beans_ledger −%', v_n;

  delete from public.loyalty_consumptions where guest_id = any(v_ids);
  get diagnostics v_n = row_count;
  raise notice 'D: loyalty_consumptions −%', v_n;

  delete from public.deposit_card_ledger where card_id in (select id from public.deposit_cards where guest_id = any(v_ids));
  get diagnostics v_n = row_count;
  raise notice 'D: deposit_card_ledger −%', v_n;

  delete from public.deposit_cards where guest_id = any(v_ids);
  get diagnostics v_n = row_count;
  raise notice 'D: deposit_cards −%', v_n;

  -- replies чекинов этих гостей: колонка FK на checkins — интроспекция
  -- (как в разделе A).
  select kcu.column_name into v_fk_col
  from information_schema.table_constraints tc
  join information_schema.key_column_usage kcu
    on tc.constraint_schema = kcu.constraint_schema
   and tc.constraint_name = kcu.constraint_name
  join information_schema.referential_constraints rc
    on tc.constraint_schema = rc.constraint_schema
   and tc.constraint_name = rc.constraint_name
  join information_schema.constraint_column_usage ccu
    on rc.unique_constraint_schema = ccu.constraint_schema
   and rc.unique_constraint_name = ccu.constraint_name
  where tc.constraint_type = 'FOREIGN KEY'
    and tc.table_schema = 'public'
    and tc.table_name = 'checkin_replies'
    and ccu.table_schema = 'public'
    and ccu.table_name = 'checkins'
  limit 1;
  if v_fk_col is not null then
    execute format('delete from public.checkin_replies where %I in (select id from public.checkins where owner_user_id = any($1))', v_fk_col)
      using v_ids;
    get diagnostics v_n = row_count;
    raise notice 'D: checkin_replies −%', v_n;
  end if;

  delete from public.checkins where owner_user_id = any(v_ids);
  get diagnostics v_n = row_count;
  raise notice 'D: checkins −%', v_n;

  -- «Прочее найденное» (жёсткие правила): все остальные одноколоночные FK
  -- на auth.users (public.users и любые другие), исключая уже обработанные
  -- таблицы и profiles (удаляется ниже явно). FK с ON DELETE SET NULL сюда
  -- НЕ берём — обрабатываются отдельным блоком ниже.
  for v_dep in
    select tc.table_schema, tc.table_name, kcu.column_name
    from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu
      on tc.constraint_schema = kcu.constraint_schema
     and tc.constraint_name = kcu.constraint_name
    join information_schema.referential_constraints rc
      on tc.constraint_schema = rc.constraint_schema
     and tc.constraint_name = rc.constraint_name
    join information_schema.constraint_column_usage ccu
      on rc.unique_constraint_schema = ccu.constraint_schema
     and rc.unique_constraint_name = ccu.constraint_name
    where tc.constraint_type = 'FOREIGN KEY'
      and ccu.table_schema = 'auth'
      and ccu.table_name = 'users'
      and rc.delete_rule in ('CASCADE', 'RESTRICT', 'NO ACTION')
      and tc.table_name not in (
        'notification_preferences', 'shop_mute_preferences', 'user_taste_profiles',
        'guest_shop_statuses', 'beans_ledger', 'loyalty_consumptions',
        'deposit_card_ledger', 'deposit_cards', 'checkin_replies', 'checkins',
        'profiles'
      )
      and (select count(*)
             from information_schema.key_column_usage k2
            where k2.constraint_schema = tc.constraint_schema
              and k2.constraint_name = tc.constraint_name) = 1
    order by tc.table_schema, tc.table_name
  loop
    execute format('delete from %I.%I where %I = any($1)', v_dep.table_schema, v_dep.table_name, v_dep.column_name)
      using v_ids;
    get diagnostics v_n = row_count;
    if v_n > 0 then
      raise notice 'D: прочее — %.% −%', v_dep.table_schema || '.' || v_dep.table_name, v_dep.column_name, v_n;
    end if;
  end loop;

  -- «Прочее найденное» (SET NULL): ссылки, которые база обнулила бы сама при
  -- удалении auth.users. Обнуляем их явно заранее — это эквивалентно
  -- поведению по умолчанию, но если таблица защищена от UPDATE триггером
  -- иммутабельности (roast_batches, 0023: prevent_roast_batch_mutation
  -- режет и UPDATE, и DELETE), авто-обнуление во время удаления auth.users
  -- уронило бы миграцию сырым триггерным отказом. Ловим это заранее и
  -- останавливаемся понятным СТОПом.
  for v_dep in
    select tc.table_schema, tc.table_name, kcu.column_name
    from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu
      on tc.constraint_schema = kcu.constraint_schema
     and tc.constraint_name = kcu.constraint_name
    join information_schema.referential_constraints rc
      on tc.constraint_schema = rc.constraint_schema
     and tc.constraint_name = rc.constraint_name
    join information_schema.constraint_column_usage ccu
      on rc.unique_constraint_schema = ccu.constraint_schema
     and rc.unique_constraint_name = ccu.constraint_name
    where tc.constraint_type = 'FOREIGN KEY'
      and ccu.table_schema = 'auth'
      and ccu.table_name = 'users'
      and rc.delete_rule = 'SET NULL'
      and tc.table_name <> 'profiles'
      and (select count(*)
             from information_schema.key_column_usage k2
            where k2.constraint_schema = tc.constraint_schema
              and k2.constraint_name = tc.constraint_name) = 1
    order by tc.table_schema, tc.table_name
  loop
    begin
      execute format('update %I.%I set %I = null where %I = any($1)', v_dep.table_schema, v_dep.table_name, v_dep.column_name, v_dep.column_name)
        using v_ids;
      get diagnostics v_n = row_count;
      if v_n > 0 then
        raise notice 'D: set null — %.% (обнулено ссылок: %)', v_dep.table_schema || '.' || v_dep.table_name, v_dep.column_name, v_n;
      end if;
    exception when others then
      execute format('select count(*) from %I.%I where %I = any($1)', v_dep.table_schema, v_dep.table_name, v_dep.column_name)
        into v_left using v_ids;
      raise exception 'D: СТОП — ссылки на удаляемых пользователей в %.% нельзя обнулить (%), а удаление учёток обязало бы базу сделать это самой (ON DELETE SET NULL) — разобрать вручную и перезапустить',
        v_dep.table_schema || '.' || v_dep.table_name, v_dep.column_name, sqlerrm;
    end;
  end loop;

  delete from public.profiles where id = any(v_ids);
  get diagnostics v_n = row_count;
  raise notice 'D: profiles −%', v_n;

  delete from auth.users where id = any(v_ids);
  get diagnostics v_n = row_count;
  raise notice 'D: auth.users −% (ожидалось 9)', v_n;
end $$;

-- D.9 пост-SELECT: целевые UUID ушли, остальные на месте (email в маске)
select count(*) as d_target_users_left from auth.users where id in
  ('0d5e3ba9-4e1f-47fa-89dc-e5a4fef32940','efd3cfa0-d31c-4dc2-830e-d016a6942215','e53d1528-754d-4f38-97bc-4714bf387138',
   '9c1ca155-788f-4efd-a290-bda5f41677f3','5436b9ed-4f51-4ea2-be58-17deba7eeab4','fa92d3e8-3a7e-47b1-a80e-9fe89ecc8dea',
   '311cfb63-6c7a-4487-a42b-fabcc30efedd','903ae741-c15a-4873-bc1b-1c1565135207','2c012ffb-ea3e-407e-b3cf-f1ea0e2f2ed0');

select count(*) as d_auth_users_total from auth.users;

select left(u.email, 2) || '***@' || split_part(u.email, '@', 2) as email_masked,
       p.role
from auth.users u
join public.profiles p on p.id = u.id
order by u.created_at, u.email;

-- ============================================================================
-- РАЗДЕЛ E. Цвет бренда пилотной кофейни
-- ============================================================================

select '=== E. brand_color пилотной кофейни ===' as section;

-- E.0 пред-SELECT «до»
select slug, brand_color as brand_color_before
from public.coffee_shops
where slug = 'shop-xo-vsevolozhsk';

do $$
declare
  v_n bigint;
begin
  select count(*) into v_n from public.coffee_shops where slug = 'shop-xo-vsevolozhsk';
  if v_n = 0 then
    raise notice 'E: кофейня shop-xo-vsevolozhsk не найдена — раздел пропускается';
    return;
  end if;

  update public.coffee_shops
  set brand_color = '#E4695E',
      updated_at = now()
  where slug = 'shop-xo-vsevolozhsk'
    and brand_color is distinct from '#E4695E';
  get diagnostics v_n = row_count;
  raise notice 'E: brand_color обновлён у % строк(и) (0 — цвет уже #E4695E, повторный прогон)', v_n;
end $$;

-- E.9 пост-SELECT «после»
select slug, brand_color as brand_color_after
from public.coffee_shops
where slug = 'shop-xo-vsevolozhsk';

-- ============================================================================
-- ИТОГ (контрольные счётчики для лога прогона)
-- ============================================================================

select '=== ИТОГ 0057 ===' as section;

select 'A: сиротских чекинов осталось' as check_name,
       count(*)::text as value
from public.checkins
where coffee_shop_id in ('shop-a-spb', 'shop-b-peterhof')
union all
select 'C: лотов TEST FLOW осталось', count(*)::text
from public.lots
where public_id in ('LOT-XO-COL-001', 'LOT-XO-ETH-002', 'LOT-XO-ETH-003', 'LOT-XO-ETH-004')
union all
select 'C: живых лотов на месте', count(*)::text
from public.lots
where public_id in ('LOT-XO-ETH-001', 'LOT-XO-COL-004', 'LOT-NS-ETH-003', 'LOT-NS-KEN-002')
union all
select 'D: auth.users всего', count(*)::text
from auth.users
union all
select 'D: целевых UUID осталось', count(*)::text
from auth.users
where id in ('0d5e3ba9-4e1f-47fa-89dc-e5a4fef32940','efd3cfa0-d31c-4dc2-830e-d016a6942215','e53d1528-754d-4f38-97bc-4714bf387138',
             '9c1ca155-788f-4efd-a290-bda5f41677f3','5436b9ed-4f51-4ea2-be58-17deba7eeab4','fa92d3e8-3a7e-47b1-a80e-9fe89ecc8dea',
             '311cfb63-6c7a-4487-a42b-fabcc30efedd','903ae741-c15a-4873-bc1b-1c1565135207','2c012ffb-ea3e-407e-b3cf-f1ea0e2f2ed0')
union all
select 'D: staff-учёток на месте', count(*)::text
from public.profiles
where role in ('barista', 'cafe_admin', 'roaster_admin', 'admin')
union all
select 'D: батч owner-xocoffee-2026-11-11 в реестре', count(*)::text
from public.loyalty_test_seeds
where batch = 'owner-xocoffee-2026-11-11'
union all
select 'E: brand_color пилота', coalesce(brand_color, '(null)')
from public.coffee_shops
where slug = 'shop-xo-vsevolozhsk';
