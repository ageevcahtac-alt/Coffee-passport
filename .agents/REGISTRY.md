# Реестр агентов

Правила ролей — `.claude/ORCHESTRATION.md`: кто пишет — тот исправляет, проверяющий только сообщает находки.

## Агенты
| агент | файл | версия | пишет | проверяет |
|---|---|---|---|---|
| main (Claude) | .claude/ORCHESTRATION.md | 2 | фичи, сложная логика, баги, весь UI; мержит только он | diff Codex — через `code-reviewer` |
| codex | AGENTS.md | 2 | `write`: миграции, CI, деплой-скрипты, шаблонные правки; дописывает по плану, если у Claude кончился лимит | `review`: каждый diff Claude перед мержем |
| code-reviewer | .claude/agents/code-reviewer.md | 2 | ничего | diff Codex: план против diff, сам перезапускает проверки |
| qa-monitor | .claude/agents/qa-monitor.md | 1 | ничего (поломки → задачи) | работоспособность сайта |
| e2e-runner | .claude/agents/e2e-runner.md | 1 | e2e-сценарии Playwright, креды .env.e2e | прогоны `npm run test:e2e` |
| designer | .claude/agents/designer.md | 1 | офферы | тренды, UX-аудит |

## Журнал задач
| дата | автор | проверяющий | задача | результат | раундов ревью |
|---|---|---|---|---|---|
| 2026-10-24 | main (Claude) | codex | 20261024-agents-install: оркестрация, раннер, site-health | fix | 2 |
| 2026-10-24 | main (Claude) | codex | 20261024-deploy-actions: deploy и server-ops через Actions, фильтр секретов | fix | 2 |
| 2026-10-24 | main (Claude) | codex | 20261024-1430-owner-cabinets: вход staff в свой кабинет, учётки владельца в проде | fix | 2 (PR #9) + 1 (PR #10) |

| 2026-10-24 | main (Claude) + codex | codex + code-reviewer | 20261024-1600-shop-lot-path: путь «магазин» после QR, флаг profile_seen_before_tasting, db-migrate | fix | 2 (PR #13) + 1 (PR #12) |
| 2026-10-24 | main (Claude) + codex | codex + code-reviewer | 20261024-1900-shop-lot-followup: проверка доставки оценок на проде, 0035 (флаг в кабинете обжарщика), отложенный каппинг в путешествии | ok | 2 (PR #15) + 1 (PR #17) + 2 (PR #18) |
| 2026-10-24 | main (Claude) | codex | 20261024-2100-barista-accounts: учётки бариста из кабинета кофейни, смена временного пароля, проверка на проде | fix | 2 (PR #21) + 1 (PR #22) + 1 (PR #23) |
| 2026-10-25 | main (Claude) | codex | 20261025-1000-barista-followups: бариста из базы в форме оценки, временный пароль закрыт в API, 72 ч и выдача нового, одна кнопка в «Команде» | ok | 2 (PR #25) |
| 2026-10-25 | main (Claude) | codex | 20261025-1415-home-colors: фон картинки «Один лот. Четыре философии» = фон сайта (разница ≤1 на проде, 390/1280 px), поля при автозаполнении как обычные; workflow verify-home-colors | ok | 2 (PR #27) |

| 2026-10-25 | main (Claude) | codex | 20261025-1700-domain-https: HTTPS на coffeepassport.ru (сертификат апекс+www, 301 с http/www/IP, адреса на домен, domain-https verify) | fix | 2 (PR #29) |
| 2026-10-25 | main (Claude) | codex | 20261025-1800-admin-role-access: /admin по роли admin через обычный вход, Basic Auth убран; фикс 500 в /admin (HeadersAdapter); workflow verify-admin-access; заявка XO найдена | fix | 1+1+1 (PR #31, #32, #33; #35 — health) |
| 2026-10-26 | main (Claude) | codex | 20261026-1200-pd-russia-only: аудит внешних доменов прода (verify-external-domains, красный на новом домене), redact — email и телефоны, server-ops весь вывод через redact, правило «данные только в России» в CLAUDE.md | fix | 2 (PR #41) |
| 2026-10-26 | main (Claude) | codex | 20261026-1500-pd-russia-map-geocode: тайлы OSM через свой nginx с кэшем, Nominatim только с сервера (/api/cafe/geocode), «Маршрут» — Яндекс, сравнение российской почты; сторож — 0 внешних доменов | fix | 2 (PR #44, доводка #45–#47) |
| 2026-10-28 | Claude | Codex review | 20261028-1400-partners-db: партнёры в базе | ok | 2 |
| 2026-10-28 | Claude | Codex review | 20261028-1630-verify-admin-xo-id: заявка XO по id | ok | 1 |
| 2026-10-28 | Claude | Codex review | 20261028-1530-four-philosophies-html: блок «Один лот. Четыре философии» — текст в HTML поверх вырезанных фото, лента карточек одной высоты и сплошная золотая линия на телефоне | ok | 2 + 1 (PR #63) |

| 2026-10-28 | Claude | Codex review | 20261028-1700-home-session-state: главная и меню «вошёл / не вошёл», middleware сессии | ok | 2 |

| 2026-11-01 | main (Kimi) | нет (тривиально, решение владельца) | repo-cleanup: __pycache__/ и *.pyc в .gitignore, удалён deploy/timeweb/__pycache__/ | ok | 0 (PR #85, CI зелёный, мерж отложен владельцем) |
| 2026-11-01 | main (Kimi) | Codex review | 20261101-1616-community-consent-checkbox: чекбокс согласия на публикацию дегустации (community-слой), isPublic через sharedTastingIsPublic; withErrorParam из stash не применён (есть authErrorPath) | ok | 1 (findings none; PR #86, CI зелёный, мерж отложен владельцем; stash@{0} droppнут) |
| 2026-11-01 | main (Kimi) | нет (только отчёт и .last_audit) | daily-check-audit: формальный аудит fbc80b4..9bdc3fc (231 коммит), отчёт docs/reports/2026-11-01-daily-check-audit.md, .last_audit обновлён | ok | 0 (PR, CI зелёный) |
| 2026-11-02 | Claude | Codex review | 20261102-1100-verify-content-checks: F-2 — verify-session-state по содержимому (меню из cabinet.ts fail-closed, маркеры страниц кабинетов), selftest 16 в workflow validate; + shebang-фикс redact.mjs | ok | 2 (PR #94) |
| 2026-11-03 | Claude | нет (аналитика, кода нет) | grain-flow-audit: аудит пути зерна (лот→заказ→отгрузка), RLS/интеграции/fail-closed; отчёт docs/reports/2026-11-03-grain-flow-audit.md, находки F-1..F-6, предложения P-1..P-6 | ok | 0 (без PR) |
| 2026-11-03 | Claude | Codex review | grain-audit-followups: P-5 — серверный гейт активации лота (0037, BEFORE INSERT OR UPDATE, имя + q_grade > 0), правки отчёта по решениям владельца, SQL онбординга в пилотный чек-лист | ok | 2 (PR #96; миграцию 0037 накатить вручную через db-migrate) |
| 2026-11-03 | Claude | Codex review | grind-converter фазы 1-2 (backlog #2): тесты ядра grindConvert + sanity таблицы (баг parseLeadingNumber на null — исправлен); TastingForm sourceRecipe → addGrindConfirmation через addTastingRecord (localStorage, БД не тронута) | ok | 2 (PR #97; носителя sourceRecipe пока нет — в чек-листе фазы 3) |
| 2026-11-03 | main (Kimi) | Codex review | grind-community-sync, фаза 3 (backlog #2): носитель sourceRecipe («Сварил по этому рецепту» → sessionStorage-флаг по лоту → taste-форма), 0038 (grind_confirmations insert-only + каскад-safe триггер, view медиан percentile_cont без identity-колонок, anon read), синк по образцу чекинов consent-gated (isPublic), идемпотентный пуш — клиентский UUID = PK серверной строки; round 1: relink + каскад; round 2: уход от content-matching к точному PK | ok | 2 (PR #101 — смержен; 0038 накатана через db-migrate, run 41843263157, verify grind_confirmations.id OK, бэкап db-before-0038.dump) |
| 2026-11-04 | main (Kimi) | Codex review | extraction-chart, доводка (backlog #1): фича была в 98bfb8e — тесты ядра (17: формула/округление/null-края/band-матрица/clamp), фикс computeExtraction на NaN/Infinity, clampPointToBand (точка не рисуется вне осей), подпись оси Y, plain-language копия про оси как ориентир, не гарантию; схема БД не тронута | ok | 2 (PR #104; round 1 — low в копии, исправлен; round 2 — clean) |
| 2026-11-06 | main (Kimi) | Codex review | 20261105-1221-e2e-foundation: e2e-фундамент — агент e2e-runner, Playwright (Chromium, webServer = next build && next start :3100, креды .env.e2e), сценарии a–e (гость/вход+согласие/рецепт/экстракция/кабинет ростерии), CI e2e.yml; код фич не тронут | ok | 2 (PR #108; round 1 — 1 high + 3 medium, исправлены; round 2 — 1 medium, supabaseEnv независимый fallback, исправлен; мерж за владельцем) |
| 2026-12-04 | main (Kimi) | Codex review | auth-smtp-dashamail: workflow auth-smtp + deploy/timeweb/auth-smtp.py (inspect/backup/apply/smoke/probe/rollback), DashaMail SMTP для Supabase Auth + AUTOCONFIRM=false; apply и откат на проде выполнены, блокер — egress-фильтр Timeweb на SMTP-порты; docs/AUTH_SMTP_DASHAMAIL.md | blocked (внешний: порты Timeweb) | ? (PR #198) |
| 2026-12-05 | main (Kimi) | — (прогон на проде) | auth-smtp-dashamail, продолжение: порты Timeweb открыты (N13244679), probe OK, apply 465 OK (бэкап auth-smtp-20261205T092739Z), живой signup → DashaMail 535 «5.7.1 Sorry, don't know anyone with those credentials» (TLS к 465 установлен, AUTH отклонён), rollback в исходное, health 200; учётка не сохранилась | blocked (внешний: креды DASHAMAIL_SMTP_USER/PASS) | ? (PR #198) |
| 2026-12-05 | main (Kimi) | — (прогон на проде) | auth-smtp-dashamail, раунд 2: свежие креды от владельца, apply 465 OK (бэкап auth-smtp-20261205T123328Z), smoke сразу после apply → снова 535 (gotrue recover + прямой smtplib — идентично, дело не в клиенте), живой signup не выполнялся, rollback в исходное, health 200; текст тикета DashaMail — в docs/AUTH_SMTP_DASHAMAIL.md | blocked (внешний: поддержка DashaMail) | ? (PR #198) |
| 2026-12-06 | main (Kimi) | — (прогон на проде) | auth-smtp-dashamail, раунд 3: поддержка DashaMail включила API/SMTP-доступ; probe OK, apply 465 OK (бэкап auth-smtp-20261206T075027Z), smoke зелёный (recover 200, SMTP DATA → 250 queued — 535 ушёл), живой signup HTTP 200 + confirmation_sent_at; прод НЕ откачен, конфиг в силе | ok (ждёт проверки ящика владельцем) | ? (PR #198) |
| 2026-12-06 | main (Kimi) | — (прогон на проде) | auth-smtp-dashamail, фикс 404 ссылки из письма: gotrue строит ссылку как origin(API_EXTERNAL_URL)+URLPath → /auth/v1/verify мимо /supabase → Next.js 404, verify не доходил (email_confirmed_at NULL). Фикс: MAILER_URLPATHS_*=/supabase/auth/v1/verify + статика /auth/confirmed на nginx (auth-confirmed.html) + GOTRUE_SITE_URL на неё (бэкапы auth-smtp-20261206T082038Z/…082726Z, бэкап nginx-конфига .bak-auth-confirmed); E2E на temp-учётке зелёный; владелец подтвердил: письмо → «Почта подтверждена», вход 200, сессия живая | ok | ? (PR #198) |
| 2026-12-06 | main (Kimi) | — (прогон на проде) | auth-smtp-dashamail, доводка recover: лендинг не имел формы нового пароля — токен сгорал. Фикс в auth-confirmed.html: type=recovery → форма (≥6, совпадение) → PUT /auth/v1/user токеном из фрагмента (apikey anon обязателен — 401 без него; подстановка __ANON_KEY__ при установке); автопроверка API + Playwright-браузер: старый пароль 400, новый 200, temp-учётки удалены | ok (принято владельцем вручную) | ? (PR #198) |
| 2026-12-06 | main (Kimi) | — (прогон на проде) | auth-smtp-dashamail, ФИНАЛ: ручная приёмка recover владельцем пройдена (форма → новый пароль → вход новым OK, старый отклонён); тестовая учётка evgeniusageev@yandex.com удалена (GET → 404), sweep auth.users — учёток захода не осталось (13 старых демо/test-учёток других задач не тронуты — решение за владельцем); хвосты: русские шаблоны писем, стилизация /auth/confirmed, перенос лендинга в app | ok (вся цепочка зелёная; мерж PR #198 за владельцем) | ? (PR #198) |

## Замены
| дата | агент | было → стало | причина |
|---|---|---|---|
| 2026-10-24 | main, codex, code-reviewer | v1 → v2 | роли по типу работы, «кто пишет — тот исправляет», ревью Codex перед каждым мержем, лимит 2 раунда, раннер на PowerShell |
