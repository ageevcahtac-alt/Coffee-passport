SET default_transaction_read_only = on;

-- ============================================================================
-- Coffee Passport — предзапусковая разведка боевой БД (перед будущей 0057)
--
-- ТОЛЬКО ЧТЕНИЕ:
--   * строка 1 включает default_transaction_read_only = on для сессии;
--   * дальше в файле только SELECT / WITH ... SELECT — ни одной команды
--     изменения данных или схемы и ни одной psql-метакоманды;
--   * скрипт НЕ оборачивается в общую транзакцию (-1 не используется): если
--     какой-то необязательной таблицы нет на конкретном контуре, psql
--     фиксирует ошибку этой одной выборки и идёт дальше по остальным разделам;
--   * колонки, которые различаются между 0001 и канонической схемой 0022+
--     (например coffee_shops.is_active против coffee_shops.status, lots.name
--     против lots.lot_number, наличие lot_ref/color_hex), читаются через
--     to_jsonb(строка) ->> 'колонка', чтобы дрейф колонки не обрывал отчёт,
--     а раздел 0 явно показал, чего в схеме нет;
--   * персональные данные не выводятся: email только в маске xx***@домен,
--     телефоны, display_name, адреса, raw_user_meta_data не выбираются;
--     дополнительно workflow пропускает весь вывод через scripts/ops/redact.mjs;
--   * в public.coffee_shops таблица кофеен называется coffee_shops (не shops);
--     «заказы» в разделе 4 — это чеки public.loyalty_consumptions (B2B-заказы
--     обжарщику живут во внешнем XO COFFEE Admin и в БД Passport не хранятся).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. МЕТАДАННЫЕ ПРОГОНА И ДРЕЙФ СХЕМЫ
-- ----------------------------------------------------------------------------
SELECT '=== 0. МЕТАДАННЫЕ ПРОГОНА И ДРЕЙФ СХЕМЫ ===' AS report_section;

SELECT
  current_database() AS database_name,
  current_user AS database_user,
  now() AS recon_at,
  current_setting('transaction_read_only') AS transaction_read_only,
  current_setting('default_transaction_read_only') AS default_transaction_read_only;

WITH expected(table_schema, table_name, column_name) AS (
  VALUES
    ('public', 'coffee_shops', 'id'),
    ('public', 'coffee_shops', 'slug'),
    ('public', 'coffee_shops', 'name'),
    ('public', 'coffee_shops', 'city'),
    ('public', 'coffee_shops', 'brand_color'),
    ('public', 'coffee_shops', 'is_active'),
    ('public', 'coffee_shops', 'status'),
    ('public', 'shop_ranks', 'id'),
    ('public', 'shop_ranks', 'shop_id'),
    ('public', 'shop_ranks', 'circuit'),
    ('public', 'shop_ranks', 'rank_name'),
    ('public', 'shop_ranks', 'rank_order'),
    ('public', 'shop_ranks', 'color_hex'),
    ('public', 'shop_ranks', 'beans_percent'),
    ('public', 'shop_ranks', 'required_spend_30d'),
    ('public', 'lots', 'id'),
    ('public', 'lots', 'public_id'),
    ('public', 'lots', 'name'),
    ('public', 'lots', 'legacy_text_id'),
    ('public', 'lots', 'status'),
    ('public', 'lots', 'is_demo'),
    ('public', 'lots', 'coffee_id'),
    ('public', 'cafe_menu_entries', 'id'),
    ('public', 'cafe_menu_entries', 'coffee_shop_id'),
    ('public', 'cafe_menu_entries', 'lot_id'),
    ('public', 'cafe_menu_entries', 'lot_ref'),
    ('public', 'cafe_menu_entries', 'is_active'),
    ('public', 'profiles', 'id'),
    ('public', 'profiles', 'role'),
    ('public', 'profiles', 'cafe_id'),
    ('public', 'profiles', 'email'),
    ('public', 'beans_ledger', 'guest_id'),
    ('public', 'beans_ledger', 'shop_id'),
    ('public', 'beans_ledger', 'delta'),
    ('public', 'loyalty_consumptions', 'guest_id'),
    ('public', 'loyalty_consumptions', 'shop_id'),
    ('public', 'cafe_ratings', 'cafe_id'),
    ('public', 'partner_profiles', 'partner_ref'),
    ('public', 'partner_invoices', 'partner_ref'),
    ('public', 'loyalty_test_seeds', 'batch'),
    ('public', 'coffee_shop_lots', 'coffee_shop_id'),
    ('auth', 'users', 'id'),
    ('auth', 'users', 'email'),
    ('auth', 'users', 'created_at'),
    ('auth', 'users', 'last_sign_in_at')
)
SELECT
  e.table_schema || '.' || e.table_name AS object_name,
  e.column_name,
  CASE
    WHEN t.table_name IS NULL THEN 'ТАБЛИЦА НЕ НАЙДЕНА'
    WHEN c.column_name IS NULL THEN 'КОЛОНКА НЕ НАЙДЕНА'
    ELSE 'ok'
  END AS schema_status,
  c.data_type
FROM expected e
LEFT JOIN information_schema.tables t
  ON t.table_schema = e.table_schema
 AND t.table_name = e.table_name
 AND t.table_type = 'BASE TABLE'
LEFT JOIN information_schema.columns c
  ON c.table_schema = e.table_schema
 AND c.table_name = e.table_name
 AND c.column_name = e.column_name
ORDER BY e.table_schema, e.table_name, e.column_name;

-- ----------------------------------------------------------------------------
-- 1. КОФЕЙНИ: все строки, счётчики лотов/меню, кандидаты на удаление
-- ----------------------------------------------------------------------------
SELECT '=== 1. КОФЕЙНИ (public.coffee_shops): ВСЕ СТРОКИ И РЕШЕНИЕ ===' AS report_section;

WITH resolved_menu AS (
  SELECT
    cme.coffee_shop_id AS shop_ref,
    coalesce(
      (to_jsonb(cme) ->> 'lot_ref')::uuid,
      (SELECT l2.id FROM public.lots l2 WHERE l2.public_id = cme.lot_id LIMIT 1)
    ) AS resolved_lot_id,
    cme.lot_id AS raw_lot_id,
    cme.is_active
  FROM public.cafe_menu_entries cme
),
shop_metrics AS (
  SELECT
    shop_ref,
    count(DISTINCT coalesce(resolved_lot_id::text, raw_lot_id)) AS lots_count,
    count(*) AS menu_items_count,
    count(*) FILTER (WHERE is_active) AS active_menu_items_count
  FROM resolved_menu
  GROUP BY shop_ref
)
SELECT
  s.id::text AS id,
  s.slug,
  s.name,
  to_jsonb(s) ->> 'city' AS city,
  to_jsonb(s) ->> 'brand_color' AS brand_color,
  CASE
    WHEN (to_jsonb(s) ->> 'is_active') IS NOT NULL THEN (to_jsonb(s) ->> 'is_active')::boolean
    WHEN (to_jsonb(s) ->> 'status') IS NOT NULL THEN (to_jsonb(s) ->> 'status') = 'active'
    ELSE NULL
  END AS is_active,
  to_jsonb(s) ->> 'status' AS status,
  CASE
    WHEN (to_jsonb(s) ->> 'is_active') IS NOT NULL THEN 'колонка is_active'
    WHEN (to_jsonb(s) ->> 'status') IS NOT NULL THEN 'колонка status'
    ELSE 'колонка активности отсутствует'
  END AS activity_source,
  coalesce(m.lots_count, 0) AS lots_count,
  coalesce(m.menu_items_count, 0) AS menu_items_count,
  coalesce(m.active_menu_items_count, 0) AS active_menu_items_count,
  CASE
    WHEN s.slug = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ (пилот XO)'
    ELSE 'КАНДИДАТ НА УДАЛЕНИЕ'
  END AS recon_decision,
  (to_jsonb(s) ->> 'created_at')::timestamptz AS created_at
FROM public.coffee_shops s
LEFT JOIN shop_metrics m ON m.shop_ref = s.slug
ORDER BY (s.slug = 'shop-xo-vsevolozhsk') DESC, s.slug;

SELECT
  count(*) AS total_shops,
  count(*) FILTER (WHERE slug = 'shop-xo-vsevolozhsk') AS kept_shops,
  count(*) FILTER (WHERE slug IS DISTINCT FROM 'shop-xo-vsevolozhsk') AS deletion_candidates,
  coalesce(bool_or(slug = 'shop-xo-vsevolozhsk'), false) AS pilot_shop_present
FROM public.coffee_shops;

-- ----------------------------------------------------------------------------
-- 2. РАНГИ: полный список + diff цветов «было → станет» по пастельной шкале
-- ----------------------------------------------------------------------------
SELECT '=== 2. РАНГИ (public.shop_ranks): БЫЛО → СТАНЕТ ===' AS report_section;

WITH target_scale(rank_name, rank_order, beans_percent, required_spend_30d, color_hex) AS (
  VALUES
    ('Первый глоток',      0,  2,     0, '#C3D6B4'),
    ('Любитель',           1,  3,  1000, '#A8C3A0'),
    ('Дегустатор',         2,  4,  2000, '#8FB08B'),
    ('Ценитель',           3,  5,  3000, '#7FC9C2'),
    ('Знаток',             4,  6,  5000, '#5FBDB6'),
    ('Кофейный энтузиаст', 5,  8,  8000, '#EE9B8E'),
    ('Хранитель вкуса',    6, 10, 10000, '#E4695E')
),
ranks_norm AS (
  SELECT
    r.id::text AS id,
    to_jsonb(r) ->> 'shop_id' AS shop_id,
    coalesce(to_jsonb(r) ->> 'circuit', 'hall') AS circuit,
    (to_jsonb(r) ->> 'rank_order')::integer AS rank_order,
    to_jsonb(r) ->> 'rank_name' AS rank_name,
    CASE
      WHEN lower(translate(btrim(to_jsonb(r) ->> 'rank_name'), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя')) = 'энтузиаст'
        THEN 'кофейный энтузиаст'
      ELSE lower(translate(btrim(to_jsonb(r) ->> 'rank_name'), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя'))
    END AS lookup_name_lc,
    (to_jsonb(r) ->> 'beans_percent')::integer AS beans_percent,
    (to_jsonb(r) ->> 'required_spend_30d')::numeric AS required_spend_30d,
    upper(to_jsonb(r) ->> 'color_hex') AS color_hex
  FROM public.shop_ranks r
)
SELECT
  rn.shop_id,
  EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = rn.shop_id) AS shop_exists,
  rn.circuit,
  rn.rank_order,
  rn.rank_name,
  rn.beans_percent AS current_beans_percent,
  ts.beans_percent AS target_beans_percent,
  rn.required_spend_30d AS current_required_spend_30d,
  ts.required_spend_30d AS target_required_spend_30d,
  coalesce(rn.color_hex, 'NULL') AS current_color_hex,
  coalesce(ts.color_hex, 'НЕТ В ШКАЛЕ') AS target_color_hex,
  CASE
    WHEN ts.color_hex IS NULL THEN coalesce(rn.color_hex, 'NULL') || ' → ? (ранг вне шкалы)'
    WHEN rn.color_hex IS NULL THEN 'NULL → ' || ts.color_hex || ' (ИЗМЕНИТСЯ)'
    WHEN rn.color_hex = ts.color_hex THEN rn.color_hex || ' → ' || ts.color_hex || ' (совпадает)'
    ELSE rn.color_hex || ' → ' || ts.color_hex || ' (ИЗМЕНИТСЯ)'
  END AS color_diff,
  CASE
    WHEN ts.rank_name IS NULL THEN 'ВНЕ ЦЕЛЕВОЙ ШКАЛЫ'
    WHEN rn.rank_name <> ts.rank_name THEN 'название: «' || rn.rank_name || '» → «' || ts.rank_name || '»'
    WHEN rn.rank_order IS DISTINCT FROM ts.rank_order THEN 'порядок отличается от целевого ' || ts.rank_order
    ELSE 'ok'
  END AS rank_note
FROM ranks_norm rn
LEFT JOIN target_scale ts
  ON lower(translate(ts.rank_name, 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя')) = rn.lookup_name_lc
ORDER BY rn.shop_id, rn.circuit, rn.rank_order NULLS LAST, rn.rank_name;

WITH target_names(rank_name) AS (
  VALUES
    ('Первый глоток'),
    ('Любитель'),
    ('Дегустатор'),
    ('Ценитель'),
    ('Знаток'),
    ('Кофейный энтузиаст'),
    ('Хранитель вкуса')
)
SELECT
  t.rank_name AS expected_rank_at_pilot,
  CASE
    WHEN EXISTS (
      SELECT 1 FROM public.shop_ranks r
      WHERE r.shop_id = 'shop-xo-vsevolozhsk'
        AND (
          lower(translate(btrim(to_jsonb(r) ->> 'rank_name'), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя'))
            = lower(translate(t.rank_name, 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя'))
          OR (t.rank_name = 'Кофейный энтузиаст'
              AND lower(translate(btrim(to_jsonb(r) ->> 'rank_name'), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя')) = 'энтузиаст')
        )
    ) THEN 'есть'
    ELSE 'ОТСУТСТВУЕТ'
  END AS presence
FROM target_names t
ORDER BY array_position(ARRAY['Первый глоток','Любитель','Дегустатор','Ценитель','Знаток','Кофейный энтузиаст','Хранитель вкуса'], t.rank_name);

-- ----------------------------------------------------------------------------
-- 3. ЛОТЫ И МЕНЮ: по каждой кофейне количество и полные названия
-- ----------------------------------------------------------------------------
SELECT '=== 3. ЛОТЫ И МЕНЮ ПО КОФЕЙНЯМ ===' AS report_section;

WITH resolved_menu AS (
  SELECT
    cme.coffee_shop_id AS shop_ref,
    coalesce(
      (to_jsonb(cme) ->> 'lot_ref')::uuid,
      (SELECT l2.id FROM public.lots l2 WHERE l2.public_id = cme.lot_id LIMIT 1)
    ) AS resolved_lot_id,
    cme.lot_id AS raw_lot_id,
    cme.is_active
  FROM public.cafe_menu_entries cme
)
SELECT
  s.slug AS shop_id,
  s.name AS shop_name,
  CASE WHEN s.slug = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ' END AS recon_decision,
  count(rm.raw_lot_id) AS menu_items_count,
  count(rm.raw_lot_id) FILTER (WHERE rm.is_active) AS active_menu_items_count,
  count(DISTINCT coalesce(rm.resolved_lot_id::text, rm.raw_lot_id)) AS distinct_lots_count
FROM public.coffee_shops s
LEFT JOIN resolved_menu rm ON rm.shop_ref = s.slug
GROUP BY s.slug, s.name
ORDER BY (s.slug = 'shop-xo-vsevolozhsk') DESC, s.slug;

-- Legacy-связи coffee_shop_lots (таблица из 0001; на канонической схеме 0022+
-- отсутствует — тогда этот отдельный SELECT попадёт в ERROR и не оборвёт отчёт)
SELECT
  s.slug AS shop_id,
  s.name AS shop_name,
  count(csl.id) AS legacy_coffee_shop_lots_rows,
  count(DISTINCT csl.lot_id) AS legacy_distinct_lots
FROM public.coffee_shops s
JOIN public.coffee_shop_lots csl ON csl.coffee_shop_id = s.id
GROUP BY s.slug, s.name
ORDER BY s.slug;

-- Полные названия всех позиций меню (по одной строке на позицию, без обрезки)
SELECT
  cme.coffee_shop_id AS shop_id,
  s.name AS shop_name,
  CASE
    WHEN s.slug = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ'
    WHEN s.slug IS NULL THEN 'КОФЕЙНЯ НЕ НАЙДЕНА'
    ELSE 'КАНДИДАТ НА УДАЛЕНИЕ'
  END AS recon_decision,
  cme.id AS menu_entry_id,
  coalesce(to_jsonb(l) ->> 'name', '(лот не найден в public.lots)') AS lot_name_full,
  coalesce(to_jsonb(l) ->> 'public_id', cme.lot_id) AS lot_public_id,
  cme.is_active AS menu_is_active,
  to_jsonb(cme) ->> 'status' AS menu_status,
  to_jsonb(l) ->> 'status' AS lot_status,
  CASE
    WHEN l.id IS NOT NULL THEN 'связан'
    WHEN EXISTS (
      SELECT 1 FROM public.lots lx WHERE to_jsonb(lx) ->> 'legacy_text_id' = cme.lot_id
    ) THEN 'совпадает только legacy_text_id (не public_id)'
    ELSE 'ЛОТ НЕ НАЙДЕН'
  END AS lot_link_status
FROM public.cafe_menu_entries cme
LEFT JOIN public.coffee_shops s ON s.slug = cme.coffee_shop_id
LEFT JOIN public.lots l
  ON l.id = coalesce(
    (to_jsonb(cme) ->> 'lot_ref')::uuid,
    (SELECT l2.id FROM public.lots l2 WHERE l2.public_id = cme.lot_id LIMIT 1)
  )
ORDER BY (s.slug = 'shop-xo-vsevolozhsk') DESC NULLS LAST, cme.coffee_shop_id, lot_name_full, cme.id;

-- Лоты каталога, не привязанные ни к одному меню (кандидаты на разбор/чистку)
SELECT
  l.id::text AS lot_id,
  to_jsonb(l) ->> 'public_id' AS public_id,
  to_jsonb(l) ->> 'name' AS lot_name_full,
  to_jsonb(l) ->> 'status' AS lot_status,
  r.slug AS roaster_slug,
  (to_jsonb(l) ->> 'created_at')::timestamptz AS created_at,
  'учтены только связи cafe_menu_entries; legacy coffee_shop_lots — отдельной выборкой выше' AS scope_note
FROM public.lots l
LEFT JOIN public.roasters r ON r.id::text = to_jsonb(l) ->> 'roaster_id'
WHERE NOT EXISTS (
  SELECT 1 FROM public.cafe_menu_entries cme
  WHERE coalesce(
    (to_jsonb(cme) ->> 'lot_ref')::uuid,
    (SELECT l2.id FROM public.lots l2 WHERE l2.public_id = cme.lot_id LIMIT 1)
  ) = l.id
)
ORDER BY r.slug NULLS LAST, lot_name_full;

-- ----------------------------------------------------------------------------
-- 4. УЧЁТКИ: общий счётчик, список тестовых кандидатов (email в маске),
--    реальные пользователи — только счётчиком
-- ----------------------------------------------------------------------------
SELECT '=== 4. УЧЁТКИ: СЧЁТЧИКИ И ТЕСТОВЫЕ КАНДИДАТЫ ===' AS report_section;

WITH classified_users AS (
  SELECT
    u.id,
    u.email,
    (to_jsonb(u) ->> 'created_at')::timestamptz AS created_at,
    (to_jsonb(u) ->> 'last_sign_in_at')::timestamptz AS last_sign_in_at,
    p.role,
    p.cafe_id,
    p.roaster_id,
    lower(translate(coalesce(u.email, ''), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя')) AS email_lc,
    split_part(lower(coalesce(u.email, '')), '@', 1) AS local_part,
    split_part(lower(coalesce(u.email, '')), '@', 2) AS domain_part
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
),
flagged AS (
  SELECT
    c.*,
    (
      c.domain_part IN ('example.com', 'example.org', 'example.net', 'invalid', 'test')
      OR c.domain_part LIKE '%.invalid'
      OR c.domain_part LIKE '%.test'
      OR c.email_lc LIKE '%test%'
      OR c.email_lc LIKE '%тест%'
      OR c.email_lc LIKE '%demo%'
      OR c.email_lc LIKE '%демо%'
      OR c.email_lc LIKE '%header-row-%'
      OR c.email_lc LIKE '%header-mlauto-%'
      OR c.local_part LIKE '%verify%'
      OR c.local_part LIKE 'session-state-%'
      OR c.local_part LIKE 'ext-domains-%'
      OR c.local_part LIKE 'domain-login-temp-%'
      OR c.local_part LIKE 'cafe-ratings-%'
      OR c.local_part LIKE 'race-%'
      OR c.local_part LIKE 'orphan-%'
      OR c.local_part LIKE 'consent-%'
      OR c.local_part LIKE '%e2e%'
      OR c.local_part LIKE '%playwright%'
      OR c.local_part LIKE '%smoke%'
      OR c.local_part LIKE '%dummy%'
      OR c.local_part LIKE '%fake%'
      OR (c.cafe_id IS NOT NULL AND c.cafe_id <> 'shop-xo-vsevolozhsk')
    ) AS is_test_candidate,
    concat_ws(
      '; ',
      CASE WHEN c.domain_part IN ('example.com', 'example.org', 'example.net', 'invalid', 'test')
             OR c.domain_part LIKE '%.invalid' OR c.domain_part LIKE '%.test'
           THEN 'служебный домен ' || c.domain_part END,
      CASE WHEN c.email_lc LIKE '%test%' OR c.email_lc LIKE '%тест%' THEN 'паттерн test/тест' END,
      CASE WHEN c.email_lc LIKE '%demo%' OR c.email_lc LIKE '%демо%' THEN 'паттерн demo/демо' END,
      CASE WHEN c.email_lc LIKE '%header-row-%' THEN 'паттерн header-row-*' END,
      CASE WHEN c.email_lc LIKE '%header-mlauto-%' THEN 'паттерн header-mlauto-*' END,
      CASE WHEN c.local_part LIKE '%verify%' THEN 'паттерн *verify* (CI/E2E)' END,
      CASE WHEN c.local_part LIKE 'session-state-%' THEN 'паттерн session-state-*' END,
      CASE WHEN c.local_part LIKE 'ext-domains-%' THEN 'паттерн ext-domains-*' END,
      CASE WHEN c.local_part LIKE 'domain-login-temp-%' THEN 'паттерн domain-login-temp-*' END,
      CASE WHEN c.local_part LIKE 'cafe-ratings-%' THEN 'паттерн cafe-ratings-*' END,
      CASE WHEN c.local_part LIKE 'race-%' THEN 'паттерн race-*' END,
      CASE WHEN c.local_part LIKE 'orphan-%' THEN 'паттерн orphan-*' END,
      CASE WHEN c.local_part LIKE 'consent-%' THEN 'паттерн consent-*' END,
      CASE WHEN c.local_part LIKE '%e2e%' OR c.local_part LIKE '%playwright%' OR c.local_part LIKE '%smoke%'
           THEN 'паттерн e2e/playwright/smoke' END,
      CASE WHEN c.local_part LIKE '%dummy%' OR c.local_part LIKE '%fake%' THEN 'паттерн dummy/fake' END,
      CASE WHEN c.cafe_id IS NOT NULL AND c.cafe_id <> 'shop-xo-vsevolozhsk'
           THEN 'роль ' || coalesce(c.role, '?') || ' на кофейне ' || c.cafe_id END
    ) AS candidate_reasons
  FROM classified_users c
)
SELECT
  count(*) AS total_users,
  count(*) FILTER (WHERE is_test_candidate) AS test_candidates_count,
  count(*) FILTER (WHERE NOT is_test_candidate) AS real_users_count
FROM flagged;

WITH classified_users AS (
  SELECT
    u.id,
    u.email,
    (to_jsonb(u) ->> 'created_at')::timestamptz AS created_at,
    (to_jsonb(u) ->> 'last_sign_in_at')::timestamptz AS last_sign_in_at,
    p.role,
    p.cafe_id,
    p.roaster_id,
    lower(translate(coalesce(u.email, ''), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя')) AS email_lc,
    split_part(lower(coalesce(u.email, '')), '@', 1) AS local_part,
    split_part(lower(coalesce(u.email, '')), '@', 2) AS domain_part
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
),
flagged AS (
  SELECT
    c.*,
    (
      c.domain_part IN ('example.com', 'example.org', 'example.net', 'invalid', 'test')
      OR c.domain_part LIKE '%.invalid'
      OR c.domain_part LIKE '%.test'
      OR c.email_lc LIKE '%test%'
      OR c.email_lc LIKE '%тест%'
      OR c.email_lc LIKE '%demo%'
      OR c.email_lc LIKE '%демо%'
      OR c.email_lc LIKE '%header-row-%'
      OR c.email_lc LIKE '%header-mlauto-%'
      OR c.local_part LIKE '%verify%'
      OR c.local_part LIKE 'session-state-%'
      OR c.local_part LIKE 'ext-domains-%'
      OR c.local_part LIKE 'domain-login-temp-%'
      OR c.local_part LIKE 'cafe-ratings-%'
      OR c.local_part LIKE 'race-%'
      OR c.local_part LIKE 'orphan-%'
      OR c.local_part LIKE 'consent-%'
      OR c.local_part LIKE '%e2e%'
      OR c.local_part LIKE '%playwright%'
      OR c.local_part LIKE '%smoke%'
      OR c.local_part LIKE '%dummy%'
      OR c.local_part LIKE '%fake%'
      OR (c.cafe_id IS NOT NULL AND c.cafe_id <> 'shop-xo-vsevolozhsk')
    ) AS is_test_candidate,
    concat_ws(
      '; ',
      CASE WHEN c.domain_part IN ('example.com', 'example.org', 'example.net', 'invalid', 'test')
             OR c.domain_part LIKE '%.invalid' OR c.domain_part LIKE '%.test'
           THEN 'служебный домен ' || c.domain_part END,
      CASE WHEN c.email_lc LIKE '%test%' OR c.email_lc LIKE '%тест%' THEN 'паттерн test/тест' END,
      CASE WHEN c.email_lc LIKE '%demo%' OR c.email_lc LIKE '%демо%' THEN 'паттерн demo/демо' END,
      CASE WHEN c.email_lc LIKE '%header-row-%' THEN 'паттерн header-row-*' END,
      CASE WHEN c.email_lc LIKE '%header-mlauto-%' THEN 'паттерн header-mlauto-*' END,
      CASE WHEN c.local_part LIKE '%verify%' THEN 'паттерн *verify* (CI/E2E)' END,
      CASE WHEN c.local_part LIKE 'session-state-%' THEN 'паттерн session-state-*' END,
      CASE WHEN c.local_part LIKE 'ext-domains-%' THEN 'паттерн ext-domains-*' END,
      CASE WHEN c.local_part LIKE 'domain-login-temp-%' THEN 'паттерн domain-login-temp-*' END,
      CASE WHEN c.local_part LIKE 'cafe-ratings-%' THEN 'паттерн cafe-ratings-*' END,
      CASE WHEN c.local_part LIKE 'race-%' THEN 'паттерн race-*' END,
      CASE WHEN c.local_part LIKE 'orphan-%' THEN 'паттерн orphan-*' END,
      CASE WHEN c.local_part LIKE 'consent-%' THEN 'паттерн consent-*' END,
      CASE WHEN c.local_part LIKE '%e2e%' OR c.local_part LIKE '%playwright%' OR c.local_part LIKE '%smoke%'
           THEN 'паттерн e2e/playwright/smoke' END,
      CASE WHEN c.local_part LIKE '%dummy%' OR c.local_part LIKE '%fake%' THEN 'паттерн dummy/fake' END,
      CASE WHEN c.cafe_id IS NOT NULL AND c.cafe_id <> 'shop-xo-vsevolozhsk'
           THEN 'роль ' || coalesce(c.role, '?') || ' на кофейне ' || c.cafe_id END
    ) AS candidate_reasons
  FROM classified_users c
)
SELECT
  f.id::text AS user_id,
  CASE
    WHEN f.email IS NULL OR btrim(f.email) = '' THEN '(без email)'
    WHEN position('@' IN f.email) <= 1 THEN '(некорректный email)'
    ELSE left(split_part(f.email, '@', 1), 2) || '***@' || split_part(f.email, '@', 2)
  END AS masked_email,
  f.role,
  f.cafe_id,
  f.created_at,
  f.last_sign_in_at,
  coalesce(bl.beans_total, 0) AS beans_balance_total,
  coalesce(bla.beans_alive, 0) AS beans_balance_alive,
  coalesce(lc.orders_count, 0) AS orders_count,
  coalesce(dc.deposit_balance, 0) AS deposit_card_balance,
  f.candidate_reasons,
  CASE
    WHEN coalesce(f.role, 'enthusiast') <> 'enthusiast' AND f.cafe_id = 'shop-xo-vsevolozhsk'
      THEN 'СТОП: staff пилотной кофейни под тестовым паттерном — проверить вручную'
    ELSE ''
  END AS safety_warning
FROM flagged f
LEFT JOIN LATERAL (
  SELECT sum(b.delta) AS beans_total
  FROM public.beans_ledger b
  WHERE b.guest_id = f.id
) bl ON true
LEFT JOIN LATERAL (
  SELECT sum(per_shop.alive) AS beans_alive
  FROM (
    SELECT b.shop_id, sum(b.delta) AS alive
    FROM public.beans_ledger b
    WHERE b.guest_id = f.id
      AND b.created_at >= (
        SELECT max(c.created_at) - interval '90 days'
        FROM public.loyalty_consumptions c
        WHERE c.guest_id = f.id AND c.shop_id = b.shop_id
      )
    GROUP BY b.shop_id
  ) per_shop
) bla ON true
LEFT JOIN LATERAL (
  SELECT count(*) AS orders_count
  FROM public.loyalty_consumptions c
  WHERE c.guest_id = f.id
) lc ON true
LEFT JOIN LATERAL (
  SELECT sum(d.balance) AS deposit_balance
  FROM public.deposit_cards d
  WHERE d.guest_id = f.id
) dc ON true
WHERE f.is_test_candidate
ORDER BY f.created_at ASC NULLS LAST, f.id;

-- ----------------------------------------------------------------------------
-- 5. ЗАВИСИМОСТИ: жёсткие FK (information_schema) и мягкие text-ссылки
-- ----------------------------------------------------------------------------
SELECT '=== 5. ЗАВИСИМОСТИ ДЛЯ БУДУЩЕЙ 0057 ===' AS report_section;

-- 5a. Все внешние ключи на coffee_shops, shop_ranks, auth.users, profiles, users
SELECT
  ccu.table_schema || '.' || ccu.table_name AS referenced_table,
  ccu.column_name AS referenced_column,
  tc.table_schema || '.' || tc.table_name AS referencing_table,
  kcu.column_name AS referencing_column,
  tc.constraint_name,
  rc.delete_rule,
  rc.update_rule
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_catalog = kcu.constraint_catalog
 AND tc.constraint_schema = kcu.constraint_schema
 AND tc.constraint_name = kcu.constraint_name
 AND tc.table_schema = kcu.table_schema
 AND tc.table_name = kcu.table_name
JOIN information_schema.referential_constraints rc
  ON tc.constraint_catalog = rc.constraint_catalog
 AND tc.constraint_schema = rc.constraint_schema
 AND tc.constraint_name = rc.constraint_name
JOIN information_schema.constraint_column_usage ccu
  ON rc.unique_constraint_catalog = ccu.constraint_catalog
 AND rc.unique_constraint_schema = ccu.constraint_schema
 AND rc.unique_constraint_name = ccu.constraint_name
WHERE tc.constraint_type = 'FOREIGN KEY'
  AND (
    (ccu.table_schema = 'public' AND ccu.table_name IN ('coffee_shops', 'shop_ranks', 'profiles', 'users'))
    OR (ccu.table_schema = 'auth' AND ccu.table_name = 'users')
  )
ORDER BY referenced_table, referencing_table, referencing_column;

-- 5b. Сколько строк в каждой таблице с мягкой text-ссылкой приходится на
--     каждую кофейню. Каждая таблица — отдельным SELECT: отсутствие одной
--     необязательной таблицы не обнуляет статистику по остальным.
SELECT 'shop_ranks.shop_id' AS source_table, r.shop_id AS shop_ref, s.name AS shop_name,
       CASE WHEN r.shop_id = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, NULL::bigint AS distinct_users_count
FROM public.shop_ranks r LEFT JOIN public.coffee_shops s ON s.slug = r.shop_id
GROUP BY r.shop_id, s.name ORDER BY (r.shop_id = 'shop-xo-vsevolozhsk') DESC, r.shop_id;

SELECT 'cafe_menu_entries.coffee_shop_id' AS source_table, cme.coffee_shop_id AS shop_ref, s.name AS shop_name,
       CASE WHEN cme.coffee_shop_id = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, NULL::bigint AS distinct_users_count
FROM public.cafe_menu_entries cme LEFT JOIN public.coffee_shops s ON s.slug = cme.coffee_shop_id
GROUP BY cme.coffee_shop_id, s.name ORDER BY (cme.coffee_shop_id = 'shop-xo-vsevolozhsk') DESC, cme.coffee_shop_id;

SELECT 'profiles.cafe_id' AS source_table, p.cafe_id AS shop_ref, s.name AS shop_name,
       CASE WHEN p.cafe_id = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, count(DISTINCT p.id) AS distinct_users_count
FROM public.profiles p LEFT JOIN public.coffee_shops s ON s.slug = p.cafe_id
WHERE coalesce(p.cafe_id, '') <> ''
GROUP BY p.cafe_id, s.name ORDER BY (p.cafe_id = 'shop-xo-vsevolozhsk') DESC, p.cafe_id;

SELECT 'guest_shop_statuses.shop_id' AS source_table, g.shop_id AS shop_ref, s.name AS shop_name,
       CASE WHEN g.shop_id = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, count(DISTINCT g.guest_id) AS distinct_users_count
FROM public.guest_shop_statuses g LEFT JOIN public.coffee_shops s ON s.slug = g.shop_id
GROUP BY g.shop_id, s.name ORDER BY (g.shop_id = 'shop-xo-vsevolozhsk') DESC, g.shop_id;

SELECT 'deposit_cards.shop_id' AS source_table, d.shop_id AS shop_ref, s.name AS shop_name,
       CASE WHEN d.shop_id = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, count(DISTINCT d.guest_id) AS distinct_users_count
FROM public.deposit_cards d LEFT JOIN public.coffee_shops s ON s.slug = d.shop_id
GROUP BY d.shop_id, s.name ORDER BY (d.shop_id = 'shop-xo-vsevolozhsk') DESC, d.shop_id;

SELECT 'beans_ledger.shop_id' AS source_table, b.shop_id AS shop_ref, s.name AS shop_name,
       CASE WHEN b.shop_id = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, count(DISTINCT b.guest_id) AS distinct_users_count
FROM public.beans_ledger b LEFT JOIN public.coffee_shops s ON s.slug = b.shop_id
GROUP BY b.shop_id, s.name ORDER BY (b.shop_id = 'shop-xo-vsevolozhsk') DESC, b.shop_id;

SELECT 'loyalty_consumptions.shop_id' AS source_table, c.shop_id AS shop_ref, s.name AS shop_name,
       CASE WHEN c.shop_id = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, count(DISTINCT c.guest_id) AS distinct_users_count
FROM public.loyalty_consumptions c LEFT JOIN public.coffee_shops s ON s.slug = c.shop_id
GROUP BY c.shop_id, s.name ORDER BY (c.shop_id = 'shop-xo-vsevolozhsk') DESC, c.shop_id;

SELECT 'partner_profiles(partner_kind=cafe)' AS source_table, pp.partner_ref AS shop_ref, s.name AS shop_name,
       CASE WHEN pp.partner_ref = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, NULL::bigint AS distinct_users_count
FROM public.partner_profiles pp LEFT JOIN public.coffee_shops s ON s.slug = pp.partner_ref
WHERE pp.partner_kind = 'cafe'
GROUP BY pp.partner_ref, s.name ORDER BY (pp.partner_ref = 'shop-xo-vsevolozhsk') DESC, pp.partner_ref;

SELECT 'partner_invoices(partner_kind=cafe)' AS source_table, pi.partner_ref AS shop_ref, s.name AS shop_name,
       CASE WHEN pi.partner_ref = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, NULL::bigint AS distinct_users_count
FROM public.partner_invoices pi LEFT JOIN public.coffee_shops s ON s.slug = pi.partner_ref
WHERE pi.partner_kind = 'cafe'
GROUP BY pi.partner_ref, s.name ORDER BY (pi.partner_ref = 'shop-xo-vsevolozhsk') DESC, pi.partner_ref;

SELECT 'reviews.coffee_shop_id' AS source_table, rv.coffee_shop_id AS shop_ref, s.name AS shop_name,
       CASE WHEN rv.coffee_shop_id = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, count(DISTINCT rv.user_id) AS distinct_users_count
FROM public.reviews rv LEFT JOIN public.coffee_shops s ON s.slug = rv.coffee_shop_id
WHERE coalesce(rv.coffee_shop_id, '') <> ''
GROUP BY rv.coffee_shop_id, s.name ORDER BY (rv.coffee_shop_id = 'shop-xo-vsevolozhsk') DESC, rv.coffee_shop_id;

SELECT 'checkins.coffee_shop_id' AS source_table, ch.coffee_shop_id AS shop_ref, s.name AS shop_name,
       CASE WHEN ch.coffee_shop_id = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, count(DISTINCT ch.owner_user_id) AS distinct_users_count
FROM public.checkins ch LEFT JOIN public.coffee_shops s ON s.slug = ch.coffee_shop_id
WHERE coalesce(ch.coffee_shop_id, '') <> ''
GROUP BY ch.coffee_shop_id, s.name ORDER BY (ch.coffee_shop_id = 'shop-xo-vsevolozhsk') DESC, ch.coffee_shop_id;

SELECT 'barista_profiles.coffee_shop_id' AS source_table, bp.coffee_shop_id AS shop_ref, s.name AS shop_name,
       CASE WHEN bp.coffee_shop_id = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, NULL::bigint AS distinct_users_count
FROM public.barista_profiles bp LEFT JOIN public.coffee_shops s ON s.slug = bp.coffee_shop_id
WHERE coalesce(bp.coffee_shop_id, '') <> ''
GROUP BY bp.coffee_shop_id, s.name ORDER BY (bp.coffee_shop_id = 'shop-xo-vsevolozhsk') DESC, bp.coffee_shop_id;

SELECT 'shop_mute_preferences.shop_id' AS source_table, sm.shop_id AS shop_ref, s.name AS shop_name,
       CASE WHEN sm.shop_id = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, count(DISTINCT sm.guest_id) AS distinct_users_count
FROM public.shop_mute_preferences sm LEFT JOIN public.coffee_shops s ON s.slug = sm.shop_id
GROUP BY sm.shop_id, s.name ORDER BY (sm.shop_id = 'shop-xo-vsevolozhsk') DESC, sm.shop_id;

SELECT 'lot_notification_reads.coffee_shop_id' AS source_table, lnr.coffee_shop_id AS shop_ref, s.name AS shop_name,
       CASE WHEN lnr.coffee_shop_id = 'shop-xo-vsevolozhsk' THEN 'ОСТАВИТЬ' ELSE 'КАНДИДАТ НА УДАЛЕНИЕ / НЕТ В КАТАЛОГЕ' END AS recon_decision,
       count(*) AS rows_count, count(DISTINCT lnr.user_id) AS distinct_users_count
FROM public.lot_notification_reads lnr LEFT JOIN public.coffee_shops s ON s.slug = lnr.coffee_shop_id
GROUP BY lnr.coffee_shop_id, s.name ORDER BY (lnr.coffee_shop_id = 'shop-xo-vsevolozhsk') DESC, lnr.coffee_shop_id;

-- 5c. Все колонки public-схемы с именами ссылок на кофейню/партнёра —
--     страховка от неучтённых таблиц (например ранних dashboard-таблиц)
SELECT
  c.table_schema || '.' || c.table_name AS table_name,
  c.column_name,
  c.data_type,
  c.is_nullable,
  EXISTS (
    SELECT 1 FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_schema = kcu.constraint_schema
     AND tc.constraint_name = kcu.constraint_name
     AND tc.table_name = kcu.table_name
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND kcu.table_schema = c.table_schema
      AND kcu.table_name = c.table_name
      AND kcu.column_name = c.column_name
  ) AS has_foreign_key
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.column_name IN ('shop_id', 'coffee_shop_id', 'cafe_id', 'partner_ref')
ORDER BY c.table_name, c.column_name;

-- ----------------------------------------------------------------------------
-- 6. АНОМАЛИИ: «сиротские» записи — сводка с количествами и списки без ПДн
-- ----------------------------------------------------------------------------
SELECT '=== 6. АНОМАЛИИ: СИРОТСКИЕ ЗАПИСИ ===' AS report_section;

-- Каждая таблица проверяется отдельным SELECT: отсутствие одной необязательной
-- таблицы фиксируется в ERROR только для неё, остальные проверки доходят до конца.
SELECT 'shop_ranks без кофейни (shop_id не в coffee_shops.slug)' AS anomaly, count(*) AS orphan_rows
FROM public.shop_ranks r WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = r.shop_id);

SELECT 'cafe_menu_entries без кофейни' AS anomaly, count(*) AS orphan_rows
FROM public.cafe_menu_entries cme WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = cme.coffee_shop_id);

SELECT 'cafe_menu_entries без лота в public.lots' AS anomaly, count(*) AS orphan_rows
FROM public.cafe_menu_entries cme
WHERE NOT EXISTS (
  SELECT 1 FROM public.lots l
  WHERE l.id = coalesce((to_jsonb(cme) ->> 'lot_ref')::uuid, (SELECT l2.id FROM public.lots l2 WHERE l2.public_id = cme.lot_id LIMIT 1))
);

SELECT 'guest_shop_statuses без кофейни' AS anomaly, count(*) AS orphan_rows
FROM public.guest_shop_statuses g WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = g.shop_id);

SELECT 'guest_shop_statuses без пользователя auth.users' AS anomaly, count(*) AS orphan_rows
FROM public.guest_shop_statuses g WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = g.guest_id);

SELECT 'guest_shop_statuses без current_rank_id/orden_rank_id в shop_ranks' AS anomaly, count(*) AS orphan_rows
FROM public.guest_shop_statuses g
WHERE (g.current_rank_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.shop_ranks r WHERE r.id = g.current_rank_id))
   OR (g.orden_rank_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.shop_ranks r WHERE r.id = g.orden_rank_id));

SELECT 'deposit_cards без кофейни' AS anomaly, count(*) AS orphan_rows
FROM public.deposit_cards d WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = d.shop_id);

SELECT 'deposit_cards без пользователя auth.users' AS anomaly, count(*) AS orphan_rows
FROM public.deposit_cards d WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = d.guest_id);

SELECT 'deposit_card_ledger без карты deposit_cards' AS anomaly, count(*) AS orphan_rows
FROM public.deposit_card_ledger dl WHERE NOT EXISTS (SELECT 1 FROM public.deposit_cards d WHERE d.id = dl.card_id);

SELECT 'beans_ledger без кофейни' AS anomaly, count(*) AS orphan_rows
FROM public.beans_ledger b WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = b.shop_id);

SELECT 'beans_ledger без пользователя auth.users' AS anomaly, count(*) AS orphan_rows
FROM public.beans_ledger b WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = b.guest_id);

SELECT 'loyalty_consumptions без кофейни' AS anomaly, count(*) AS orphan_rows
FROM public.loyalty_consumptions c WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = c.shop_id);

SELECT 'loyalty_consumptions без пользователя auth.users' AS anomaly, count(*) AS orphan_rows
FROM public.loyalty_consumptions c WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = c.guest_id);

SELECT 'profiles без пользователя auth.users' AS anomaly, count(*) AS orphan_rows
FROM public.profiles p WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id);

SELECT 'auth.users без строки public.profiles (только счётчик)' AS anomaly, count(*) AS orphan_rows
FROM auth.users u WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id);

SELECT 'profiles.cafe_id указывает на несуществующую кофейню' AS anomaly, count(*) AS orphan_rows
FROM public.profiles p WHERE coalesce(p.cafe_id, '') <> '' AND NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = p.cafe_id);

SELECT 'partner_profiles(cafe) без кофейни' AS anomaly, count(*) AS orphan_rows
FROM public.partner_profiles pp WHERE pp.partner_kind = 'cafe' AND NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = pp.partner_ref);

SELECT 'partner_invoices(cafe) без кофейни' AS anomaly, count(*) AS orphan_rows
FROM public.partner_invoices pi WHERE pi.partner_kind = 'cafe' AND NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = pi.partner_ref);

SELECT 'cafe_ratings без кофейни' AS anomaly, count(*) AS orphan_rows
FROM public.cafe_ratings cr WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = cr.cafe_id);

SELECT 'reviews без кофейни (coffee_shop_id заполнен)' AS anomaly, count(*) AS orphan_rows
FROM public.reviews rv WHERE coalesce(rv.coffee_shop_id, '') <> '' AND NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = rv.coffee_shop_id);

SELECT 'checkins без кофейни (coffee_shop_id заполнен)' AS anomaly, count(*) AS orphan_rows
FROM public.checkins ch WHERE coalesce(ch.coffee_shop_id, '') <> '' AND NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = ch.coffee_shop_id);

SELECT 'barista_profiles без кофейни' AS anomaly, count(*) AS orphan_rows
FROM public.barista_profiles bp WHERE coalesce(bp.coffee_shop_id, '') <> '' AND NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = bp.coffee_shop_id);

SELECT 'shop_mute_preferences без кофейни' AS anomaly, count(*) AS orphan_rows
FROM public.shop_mute_preferences sm WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = sm.shop_id);

SELECT 'lot_notification_reads без кофейни' AS anomaly, count(*) AS orphan_rows
FROM public.lot_notification_reads lnr WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = lnr.coffee_shop_id);

-- Детализация осиротевших ссылок на кофейни (только slug и счётчики, по таблицам)
SELECT r.shop_id AS missing_shop_slug, 'shop_ranks.shop_id' AS source_table, count(*) AS orphan_rows
FROM public.shop_ranks r WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = r.shop_id)
GROUP BY r.shop_id ORDER BY r.shop_id;

SELECT cme.coffee_shop_id AS missing_shop_slug, 'cafe_menu_entries.coffee_shop_id' AS source_table, count(*) AS orphan_rows
FROM public.cafe_menu_entries cme WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = cme.coffee_shop_id)
GROUP BY cme.coffee_shop_id ORDER BY cme.coffee_shop_id;

SELECT g.shop_id AS missing_shop_slug, 'guest_shop_statuses.shop_id' AS source_table, count(*) AS orphan_rows
FROM public.guest_shop_statuses g WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = g.shop_id)
GROUP BY g.shop_id ORDER BY g.shop_id;

SELECT d.shop_id AS missing_shop_slug, 'deposit_cards.shop_id' AS source_table, count(*) AS orphan_rows
FROM public.deposit_cards d WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = d.shop_id)
GROUP BY d.shop_id ORDER BY d.shop_id;

SELECT b.shop_id AS missing_shop_slug, 'beans_ledger.shop_id' AS source_table, count(*) AS orphan_rows
FROM public.beans_ledger b WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = b.shop_id)
GROUP BY b.shop_id ORDER BY b.shop_id;

SELECT c.shop_id AS missing_shop_slug, 'loyalty_consumptions.shop_id' AS source_table, count(*) AS orphan_rows
FROM public.loyalty_consumptions c WHERE NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = c.shop_id)
GROUP BY c.shop_id ORDER BY c.shop_id;

SELECT p.cafe_id AS missing_shop_slug, 'profiles.cafe_id' AS source_table, count(*) AS orphan_rows
FROM public.profiles p WHERE coalesce(p.cafe_id, '') <> '' AND NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = p.cafe_id)
GROUP BY p.cafe_id ORDER BY p.cafe_id;

SELECT pp.partner_ref AS missing_shop_slug, 'partner_profiles.partner_ref' AS source_table, count(*) AS orphan_rows
FROM public.partner_profiles pp WHERE pp.partner_kind = 'cafe' AND NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = pp.partner_ref)
GROUP BY pp.partner_ref ORDER BY pp.partner_ref;

SELECT pi.partner_ref AS missing_shop_slug, 'partner_invoices.partner_ref' AS source_table, count(*) AS orphan_rows
FROM public.partner_invoices pi WHERE pi.partner_kind = 'cafe' AND NOT EXISTS (SELECT 1 FROM public.coffee_shops s WHERE s.slug = pi.partner_ref)
GROUP BY pi.partner_ref ORDER BY pi.partner_ref;

-- Профили без auth.users: без email, имени и телефона
SELECT p.id::text AS profile_id, p.role, p.cafe_id, p.created_at
FROM public.profiles p
WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id)
ORDER BY p.created_at;

-- ----------------------------------------------------------------------------
-- 7. СЮРПРИЗЫ: тестовые сиды на боевых учётках, неучтённые таблицы,
--    несходящиеся балансы, расхождения рангов и прочие находки
-- ----------------------------------------------------------------------------
SELECT '=== 7. СЮРПРИЗЫ И НЕОБЫЧНОЕ ===' AS report_section;

-- 7a. Реестр тестовых сидов 0041 (могут быть на боевой учётке владельца
--     shop-xo-vsevolozhsk, которая НЕ попадает под тестовые паттерны email)
SELECT batch, table_name, count(*) AS seeded_rows, min(created_at) AS first_seeded_at
FROM public.loyalty_test_seeds
GROUP BY batch, table_name
ORDER BY batch, table_name;

-- Владельцы сидов — ТОЛЬКО агрегированными счётчиками (без id и email):
-- если real_pattern_owners_count > 0, сид 0041 лежит на боевой учётке,
-- которая не попадёт под удаление тестовых пользователей (точечный откат — 0042).
WITH seed_owner_rows AS (
  SELECT
    ts.batch,
    u.id AS user_id,
    lower(translate(coalesce(u.email, ''), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя')) AS email_lc,
    split_part(lower(translate(coalesce(u.email, ''), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя')), '@', 2) AS domain_part,
    p.role,
    p.cafe_id
  FROM public.loyalty_test_seeds ts
  LEFT JOIN public.loyalty_consumptions lc ON ts.table_name = 'loyalty_consumptions' AND lc.id = ts.row_id
  LEFT JOIN public.beans_ledger bl ON ts.table_name = 'beans_ledger' AND bl.id = ts.row_id
  LEFT JOIN public.deposit_cards dc_direct ON ts.table_name = 'deposit_cards' AND dc_direct.id = ts.row_id
  LEFT JOIN public.deposit_card_ledger dcl ON ts.table_name = 'deposit_card_ledger' AND dcl.id = ts.row_id
  LEFT JOIN public.deposit_cards dc_from_ledger ON dc_from_ledger.id = dcl.card_id
  LEFT JOIN public.guest_shop_statuses gs ON ts.table_name = 'guest_shop_statuses' AND gs.id = ts.row_id
  LEFT JOIN auth.users u ON u.id = coalesce(lc.guest_id, bl.guest_id, dc_direct.guest_id, dc_from_ledger.guest_id, gs.guest_id)
  LEFT JOIN public.profiles p ON p.id = u.id
)
SELECT
  batch,
  count(DISTINCT user_id) AS distinct_owners_total,
  count(DISTINCT user_id) FILTER (
    WHERE domain_part IN ('example.com', 'example.org', 'example.net', 'invalid', 'test')
       OR domain_part LIKE '%.invalid' OR domain_part LIKE '%.test'
       OR email_lc LIKE '%test%' OR email_lc LIKE '%тест%'
       OR email_lc LIKE '%demo%' OR email_lc LIKE '%демо%'
       OR email_lc LIKE '%header-row-%' OR email_lc LIKE '%header-mlauto-%'
       OR email_lc LIKE '%verify%'
  ) AS test_pattern_owners_count,
  count(DISTINCT user_id) FILTER (
    WHERE user_id IS NOT NULL
      AND NOT (
        domain_part IN ('example.com', 'example.org', 'example.net', 'invalid', 'test')
        OR domain_part LIKE '%.invalid' OR domain_part LIKE '%.test'
        OR email_lc LIKE '%test%' OR email_lc LIKE '%тест%'
        OR email_lc LIKE '%demo%' OR email_lc LIKE '%демо%'
        OR email_lc LIKE '%header-row-%' OR email_lc LIKE '%header-mlauto-%'
        OR email_lc LIKE '%verify%'
      )
  ) AS real_pattern_owners_count,
  count(DISTINCT user_id) FILTER (WHERE role IS NOT NULL AND role <> 'enthusiast') AS staff_owners_count,
  count(*) FILTER (WHERE user_id IS NULL) AS unresolved_owner_rows
FROM seed_owner_rows
GROUP BY batch
ORDER BY batch;

-- 7b. Отрицательный остаток журнала зёрен — только счётчики по кофейням
SELECT
  shop_id,
  count(*) AS accounts_with_negative_ledger,
  sum(raw_ledger_sum) AS total_negative_beans,
  min(raw_ledger_sum) AS worst_negative_balance
FROM (
  SELECT b.guest_id, b.shop_id, sum(b.delta) AS raw_ledger_sum
  FROM public.beans_ledger b
  GROUP BY b.guest_id, b.shop_id
  HAVING sum(b.delta) < 0
) neg
GROUP BY shop_id
ORDER BY total_negative_beans, shop_id;

-- 7c. Отрицательный баланс карты-депозита — только счётчики по кофейням
SELECT
  d.shop_id,
  count(*) AS cards_with_negative_balance,
  sum(d.balance) AS total_negative_balance
FROM public.deposit_cards d
WHERE d.balance < 0
GROUP BY d.shop_id
ORDER BY total_negative_balance, d.shop_id;

-- 7d. Кофейни каталога без единой строки меню и без рангов
SELECT s.slug, s.name, to_jsonb(s) ->> 'status' AS status, to_jsonb(s) ->> 'brand_color' AS brand_color
FROM public.coffee_shops s
WHERE NOT EXISTS (SELECT 1 FROM public.cafe_menu_entries cme WHERE cme.coffee_shop_id = s.slug)
   OR NOT EXISTS (SELECT 1 FROM public.shop_ranks r WHERE r.shop_id = s.slug)
ORDER BY s.slug;

-- 7e. Ранги, у которых нарушен порядок порогов required_spend_30d
--     (более высокий rank_order имеет меньший порог, чем нижний)
WITH ordered_ranks AS (
  SELECT
    shop_id,
    coalesce(to_jsonb(r) ->> 'circuit', 'hall') AS circuit,
    (to_jsonb(r) ->> 'rank_order')::integer AS rank_order,
    to_jsonb(r) ->> 'rank_name' AS rank_name,
    (to_jsonb(r) ->> 'required_spend_30d')::numeric AS required_spend_30d,
    lag((to_jsonb(r) ->> 'required_spend_30d')::numeric) OVER (
      PARTITION BY shop_id, coalesce(to_jsonb(r) ->> 'circuit', 'hall')
      ORDER BY (to_jsonb(r) ->> 'rank_order')::integer
    ) AS prev_spend
  FROM public.shop_ranks r
)
SELECT shop_id, circuit, rank_order, rank_name, required_spend_30d, prev_spend
FROM ordered_ranks
WHERE required_spend_30d < prev_spend
ORDER BY shop_id, circuit, rank_order;

-- 7f. Таблицы public, которых нет в миграциях 0001–0056 (возможные ручные/временные)
WITH known_tables(table_name) AS (
  VALUES
    ('app_settings'), ('barista_profiles'), ('beans_ledger'), ('cafe_menu_entries'),
    ('cafe_ratings'), ('checkin_replies'), ('checkins'), ('coffee_flavors'),
    ('coffee_shop_lots'), ('coffee_shop_members'), ('coffee_shops'), ('coffees'),
    ('coffee_lots'), ('custom_brew_methods'), ('deposit_card_ledger'), ('deposit_cards'),
    ('equipment_garage'), ('events'), ('flavor_tags'), ('green_lots'),
    ('grind_confirmations'), ('guest_shop_statuses'), ('lots'), ('lot_notification_reads'),
    ('loyalty_consumptions'), ('loyalty_test_seeds'), ('loyalty_transactions'),
    ('notification_preferences'), ('partner_invoices'), ('partner_profiles'),
    ('partner_requests'), ('platform_feedback'), ('profiles'), ('qr_codes'),
    ('recipe_publish_events'), ('recipes'), ('reference_roast_profiles'),
    ('reference_taste_profiles'), ('review_flavors'), ('review_replies'),
    ('reviews'), ('roaster_members'), ('roasters'), ('roast_batches'),
    ('shop_mute_preferences'), ('shop_ranks'), ('subscriptions'),
    ('user_flavor_preferences'), ('user_taste_profiles'), ('users')
)
SELECT t.tablename AS unexpected_public_table
FROM pg_tables t
WHERE t.schemaname = 'public'
  AND NOT EXISTS (SELECT 1 FROM known_tables k WHERE k.table_name = t.tablename)
ORDER BY t.tablename;

-- 7g. Зёрна в журнале при полном отсутствии чеков — только счётчики по кофейням
SELECT
  b.shop_id,
  count(DISTINCT b.guest_id) AS accounts_with_beans_without_checks,
  count(*) AS ledger_rows,
  sum(b.delta) AS net_ledger_sum_without_checks
FROM public.beans_ledger b
WHERE NOT EXISTS (
  SELECT 1 FROM public.loyalty_consumptions c
  WHERE c.guest_id = b.guest_id AND c.shop_id = b.shop_id
)
GROUP BY b.shop_id
ORDER BY b.shop_id;

-- 7h. Сводный инвентарь всех таблиц public/auth с числом колонок
SELECT
  t.schemaname AS schema_name,
  t.tablename AS table_name,
  count(c.column_name) AS columns_count
FROM pg_tables t
LEFT JOIN information_schema.columns c
  ON c.table_schema = t.schemaname AND c.table_name = t.tablename
WHERE t.schemaname IN ('public', 'auth')
GROUP BY t.schemaname, t.tablename
ORDER BY t.schemaname, t.tablename;

SELECT '=== КОНЕЦ РАЗВЕДКИ (данные не изменялись) ===' AS report_section;
