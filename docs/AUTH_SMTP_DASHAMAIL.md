# SMTP-релей DashaMail для Supabase Auth + обязательное подтверждение email

Статус на 2026-12-06 (финал): **вся цепочка зелёная и принята владельцем вручную:
доставка (250 OK) → письмо → подтверждение email → вход → recover (форма нового
пароля на /auth/confirmed) → вход с новым паролём → cleanup**. Тестовая учётка
`evgeniusageev@yandex.com` удалена (GET → 404), учёток auth-smtp-захода в базе
не осталось. Конфиг DashaMail и `AUTOCONFIRM=false` — в силе на проде. Осталось:
мерж PR #198 (мержит владелец) и хвосты из раздела «Открытые хвосты».

История: 2026-12-05 (раунд 2) — DashaMail отклонял SMTP-креды
(`535 5.7.1 Sorry, don't know anyone with those credentials`, дважды, два независимых
клиента) — вопрос ушёл в поддержку DashaMail; раунд 2 был откачен.

История: 2026-12-04 — внешний блокер Timeweb (исходящие SMTP-порты закрыты на уровне
сети хостера), снят тикетом N13244679.

## Цель

- Письма Supabase Auth (подтверждение регистрации, сброс пароля) — через российский
  релей DashaMail вместо внутренней заглушки `supabase-mail` (письма наружу не уходили
  вообще). Правило «данные только в России» — CLAUDE.md.
- Обязательное подтверждение email при регистрации: `GOTRUE_MAILER_AUTOCONFIRM=false`.

## Целевая конфигурация (без секретов)

| Параметр | Значение |
|---|---|
| SMTP host | `smtps.dashasender.ru` (193.176.233.30) |
| Порт | 465 (SSL); fallback 2525 (STARTTLS) — gomail в gotrue: 465 = implicit TLS, прочие = STARTTLS |
| From | `noreply@coffeepassport.ru`, имя отправителя «Кофейный паспорт» |
| Логин/пароль | GitHub Secrets `DASHAMAIL_SMTP_USER` / `DASHAMAIL_SMTP_PASS` (на сервер — stdin-JSON, в логах не печатаются) |
| Autoconfirm | `false` (ключ в `.env` — `ENABLE_EMAIL_AUTOCONFIRM`, compose маппит в `GOTRUE_MAILER_AUTOCONFIRM`) |

Файлы: workflow `.github/workflows/auth-smtp.yml`, серверный скрипт `deploy/timeweb/auth-smtp.py`
(на сервере — `/opt/coffee-passport/supabase/.env`, стек docker compose + Envoy).

## Режимы workflow

`gh workflow run auth-smtp --ref <ветка> -f mode=<режим>`:

- `inspect` — только чтение: маппинг GOTRUE_* → .env, mailer/SMTP-ключи .env и env контейнера
  (user/pass маскируются), статус контейнера, хвост логов auth.
- `backup` — копия `.env` + compose-файлов в `/opt/coffee-passport/backups/auth-smtp-<UTC>/`.
- `apply` (`-f smtp_port=465|2525`) — бэкап + запись конфига + recreate ТОЛЬКО контейнера auth
  (`up -d --no-deps auth`) + сверка env контейнера + внешний health.
- `smoke` — временная учётка (admin API) → `/auth/v1/recover` через релей → логи auth →
  прямой SMTP-сеанс кредами контейнера → учётка удалена.
- `probe` — DNS/TCP-диагностика egress (только чтение).
- `rollback` (`-f backup_name=auth-smtp-<UTC>`, пусто — самый ранний) — восстановить `.env`
  из бэкапа + recreate только auth.

## Хронология 2026-12-04

1. Inspect: на пилоте `GOTRUE_MAILER_AUTOCONFIRM=true`; SMTP — внутренняя заглушка
   `supabase-mail:2500` (`fake_sender`), реальная отправка никогда не настраивалась.
2. Бэкап: `/opt/coffee-passport/backups/auth-smtp-20261204T155203Z`.
3. Apply (465): конфиг записан, контейнер auth пересоздан, env сверен — OK.
4. Smoke: `/auth/v1/recover` → 504 (10 с, `context deadline exceeded`) — TCP до
   `smtps.dashasender.ru:465` таймаут. Fallback 2525 — то же самое.
5. Probe: до `smtps.dashasender.ru` (193.176.233.30) порты 465/2525/587/25 — DROP (таймаут),
   порт 443 — мгновенный RST (хост доступен!); smtp.yandex.ru/smtp.mail.ru (IPv4) 465/587 —
   тоже таймаут; egress на 443 (coffeepassport.ru, github.com) — OK. Firewall сервера чист
   (iptables OUTPUT/INPUT — ACCEPT, nft — только стандартный Docker NAT).
   **Вывод: исходящие SMTP-порты (25/465/587/2525) фильтрует сеть Timeweb** — для любых
   назначений. Это касается любого SMTP-релея (Yandex Postbox и др. — та же стена).
6. Rollback из `auth-smtp-20261204T155203Z`: прод возвращён в исходное состояние
   (`AUTOCONFIRM=true`, `supabase-mail`), регистрация работает. Бэкапы рядом:
   `auth-smtp-20261204T155307Z` (перед apply 465), `auth-smtp-20261204T155522Z` (перед apply 2525).

## Хронология 2026-12-05 (порты открыты, креды отклонены)

1. Владелец: тикет Timeweb N13244679 — исходящие 25/465/587/2525 открыты.
2. Probe: `smtps.dashasender.ru` 465/2525/587/25 — TCP OK (2525/587/25 отдают
   `220 … MailerQ ESMTP`; на 465 баннера нет — implicit TLS, это норма), контрольные
   smtp.yandex.ru/smtp.mail.ru — OK. Egress-фильтр снят.
3. Apply 465 (бэкап `auth-smtp-20261205T092739Z`): конфиг записан, контейнер auth
   пересоздан, env сверен (host/port/user/pass/admin/sender/autoconfirm — OK),
   внешний health 401 — шлюз жив.
4. Живой тест: signup `evgeniusageev@yandex.com` через публичный API → HTTP 500
   `Error sending confirmation email`. В логах auth (request_id совпал):
   **`535 "5.7.1 Sorry, don't know anyone with those credentials"`** — TCP и TLS к
   465 установлены, AUTH отклонён: релей не принимает логин/пароль из
   `DASHAMAIL_SMTP_USER` / `DASHAMAIL_SMTP_PASS`. Fallback 2525 не применялся:
   535 — отказ аутентификации, а не таймаут; порты submission у DashaMail
   эквивалентны, та же пара кредов даст тот же 535.
5. Побочных эффектов нет: пользователь НЕ сохранился в `auth.users` (gotrue откатывает
   создание при ошибке отправки письма; SELECT по email — 0 rows). Вход сразу после
   signup корректно отклонён (400 `invalid_credentials` — учётки не существует).
6. Rollback из `auth-smtp-20261205T092739Z` — прод в исходном состоянии
   (`AUTOCONFIRM=true`, `supabase-mail`), health 200, сайт 200.

## Хронология 2026-12-05, раунд 2 (свежие креды — снова 535)

1. Владелец обновил `DASHAMAIL_SMTP_USER` / `DASHAMAIL_SMTP_PASS` (свежие креды из
   DashaMail, проверены: без пробелов, поля не перепутаны).
2. Apply 465 (бэкап `auth-smtp-20261205T123328Z`): конфиг записан, контейнер auth
   пересоздан, env сверен — OK, внешний health 401.
3. Smoke сразу после apply: `/auth/v1/recover` → 500 `Error sending recovery email`;
   в логах auth — тот же `535 "5.7.1 Sorry, don't know anyone with those credentials"`.
   Прямой сеанс smtplib кредами из env контейнера: `SMTPAuthenticationError:
   (535, b"5.7.1 Sorry, don't know anyone with those credentials")` на команде AUTH.
   **Два независимых клиента (gomail в gotrue и python smtplib) с одними и теми же
   значениями получают идентичный отказ** — дело не в клиенте и не в способе
   подключения: релей не опознаёт креды. Живой signup не выполнялся (по инструкции).
4. Rollback из `auth-smtp-20261205T123328Z` — прод в исходном состоянии, health 200,
   сайт 200.

Текст для тикета в DashaMail (отправляет владелец):

> SMTP-отправка через `smtps.dashasender.ru:465` (SSL) отклоняется на этапе AUTH:
> `535 5.7.1 Sorry, don't know anyone with those credentials`. Проверено двумя
> клиентами (Go gomail и Python smtplib) с заведомо свежими кредами — ответ
> идентичен. TCP/TLS к 465 устанавливается, banner/EHLO проходят. IP отправителя:
> 147.45.102.186. Время попыток: 2026-12-05 12:34 UTC. Просим проверить: включён ли
> SMTP-доступ для аккаунта, что является логином (email аккаунта?), действует ли
> пароль для SMTP (или нужен отдельный пароль/API-ключ), нет ли IP-фильтра.

## Хронология 2026-12-06, раунд 3 (доступ включён — релей принимает)

1. Владелец: поддержка DashaMail включила доступ по API для аккаунта. Секреты
   `DASHAMAIL_SMTP_USER` / `DASHAMAIL_SMTP_PASS` не менялись.
2. Probe (run 47624716259): egress открыт — `smtps.dashasender.ru` 465 OK (implicit
   TLS, без баннера — норма), 2525/587/25 OK (`220 … MailerQ ESMTP`), контрольные
   хосты и firewall — чисто.
3. Apply 465 (run 47624796525, бэкап `auth-smtp-20261206T075027Z`): конфиг записан,
   контейнер auth пересоздан, env сверен (host/port/user/pass/admin/sender/
   autoconfirm=false — OK), внешний health 401 — шлюз жив.
4. Smoke (run 47624912717): временная учётка → `/auth/v1/recover` → **HTTP 200**;
   прямой SMTP-сеанс кредами контейнера: `SMTP login ok`,
   `SMTP DATA -> 250 2.0.0 Ok, your message has been queued`. **535 больше нет** —
   те же креды релей принимает. Временная учётка удалена (DELETE 200, GET 404).
5. Живой тест: signup `evgeniusageev@yandex.com` через публичный API → **HTTP 200**,
   пользователь создан (id `53c7d727-6cd5-4ac1-8856-b0fadf0b016d`),
   `confirmation_sent_at=2026-12-06T07:53:58Z`, `email_verified=false` — письмо
   с подтверждением ушло через релей. СТОП-ТОЧКА: владелец проверяет ящик
   (входящие/спам). Прод НЕ откачен — конфиг DashaMail и `AUTOCONFIRM=false`
   остаются в силе.

## Хронология 2026-12-06, фикс 404 ссылки подтверждения

1. Живой клик по ссылке из письма раунда 3 → 404 на coffeepassport.ru. Диагностика:
   `email_confirmed_at` тестового пользователя NULL, в логах auth — ни одного
   `/verify` от владельца: клик до gotrue не доходил вообще.
2. Причина: gotrue строит ссылку из письма как `origin(API_EXTERNAL_URL)` +
   `MAILER_URLPATHS_*`, игнорируя путь в `API_EXTERNAL_URL`
   (`…/supabase/auth/v1`). С дефолтным `/auth/v1/verify` ссылка была
   `https://coffeepassport.ru/auth/v1/verify?…` → nginx отдаёт её в Next.js →
   404 (роута нет). Подтверждено `admin/generate_link`: action_link именно такого
   вида. Envoy/nginx-проксирование не при чём — verify через
   `/supabase/auth/v1/verify` ходит без apikey (явный роут в envoy).
3. Фикс (коммиты `37bcf2c`, `6a26168`, ветка ops/auth-smtp-dashamail):
   - `MAILER_URLPATHS_INVITE/CONFIRMATION/RECOVERY/EMAIL_CHANGE` =
     `/supabase/auth/v1/verify` — ссылка из письма теперь проходит
     nginx → envoy → gotrue (пишется apply'ем auth-smtp.py);
   - лендинг после verify: gotrue редиректит на `SITE_URL` с `#access_token=…`
     (implicit, signup без PKCE) или `?code=…` (PKCE из приложения) — главная ни
     то, ни другое не обрабатывает. Новая статическая страница
     `deploy/timeweb/auth-confirmed.html`, отдаётся nginx'ом
     (`location = /auth/confirmed`, без перевыкатки Next.js): `#access_token` →
     «Почта подтверждена» + кнопка входа (токены стираются из адресной строки),
     `?code` → проброс в `/auth/callback` приложения, `#error` → «ссылка
     недействительна или истекла»;
   - `GOTRUE_SITE_URL` = `https://coffeepassport.ru/auth/confirmed` (пишется
     apply'ем; `${SITE_URL}` в compose использует только auth).
4. Apply (бэкап `auth-smtp-20261206T082726Z`), затем E2E на временной учётке
   (admin generate_link → клик curl'ом): ссылка
   `/supabase/auth/v1/verify` → 303 → `/auth/confirmed#access_token=…` →
   лендинг 200, `email_confirmed_at` проставлен, учётка удалена.
5. Старый тестовый пользователь раунда 3 удалён (GET → 404), выполнена новая
   регистрация `evgeniusageev@yandex.com` через публичный API → HTTP 200,
   `confirmation_sent_at` проставлен — письмо с исправленной ссылкой отправлено.
   Владелец кликнул ссылку из нового письма: страница «Почта подтверждена»,
   `email_confirmed_at=2026-12-06T08:40:07Z`. Вход: `POST /token
   ?grant_type=password` → 200 (bearer, expires 3600), `GET /user` с токеном →
   200 — сессия живая.

## Хронология 2026-12-06, доводка recover-флоу (форма нового пароля)

1. Факт с прода: клик по ссылке сброса → лендинг показывал текст и кнопку «Войти»,
   но формы задания нового пароля нет нигде — recovery-токен сгорал, пароль не
   менялся. Блокер запуска лояльности.
2. Фикс (всё в той же статике `deploy/timeweb/auth-confirmed.html`, без перевыкатки
   приложения): для `#access_token=…&type=recovery` лендинг показывает форму
   «Новый пароль + подтверждение» (валидация: ≥6 символов, совпадение) и по
   submit вызывает `PUT /supabase/auth/v1/user` с `Authorization: Bearer
   <access_token>` — тот же вызов, что делает supabase-js `auth.updateUser`.
   Envoy требует заголовок `apikey` (без него 401 — проверено): в страницу при
   установке подставляется публичный anon-ключ (плейсхолдер `__ANON_KEY__` →
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` из app/.env.local; команда — в шапке файла).
   После успеха — экран «Пароль обновлён» + кнопка «Войти». Токен из адресной
   строки стирается (history.replaceState). `?code` (PKCE) — по-прежнему проброс
   в `/auth/callback` приложения.
3. Автопроверка на временной учётке (два независимых прогона):
   - API-уровень: recover-link → verify 303 (type=recovery, токен в фрагменте) →
     `PUT /user` без apikey → 401, с apikey → 200 → вход старым паролём 400,
     новым 200;
   - браузер (Playwright, прод-страница): форма показана → валидация
     несовпадения → смена → экран «Пароль обновлён»; вход старым 400, новым 200;
   - обе временные учётки удалены (GET → 404).
4. Тестовая учётка `evgeniusageev@yandex.com` (id `4d6e7fb9-…`) НЕ удалялась и
   оставлена как есть (подтверждена, пароль из отчёта раунда 3). На неё заново
   отправлен recover (HTTP 200 — релей принял).
5. Ручная приёмка владельцем: письмо о сбросе → форма «Новый пароль» → пароль
   сохранён → вход с новым пускает, старый отклонён. **Recover-флоу принят.**
6. Cleanup: тестовая учётка удалена (GET → 404). Sweep по auth.users (20
   пользователей): учёток auth-smtp-захода не осталось; 13 старых тестовых/
   демо-учёток других задач (e2e-continuity-*, loyalty-test-*, kitchen-test-*,
   diag-t1, p16-test-claim, admin/roaster/cafe/barista@test.com) — НЕ тронуты,
   их судьба — отдельное решение владельца (часть может быть демо-учётками
   пилота).

## Открытые хвосты (в заход лояльности и дальше)

- Русские шаблоны писем (`MAILER_TEMPLATES_*` + файлы на сервере) — сейчас
  дефолтные gotrue, английские.
- Стилизация `/auth/confirmed` под дизайн приложения — сейчас визуальный минимум.
- Перенос `/auth/confirmed` в app (роут + `emailRedirectTo` в signUp + шаблон
  письма с `{{ .TokenHash }}`/verifyOtp — закрывает PKCE-клик из другого
  браузера); после появления app-роута убрать `location = /auth/confirmed`
  из nginx и вернуть отдачу приложению.
- `GOTRUE_MAILER_EXTERNAL_HOSTS` — в логах auth warning про X-Forwarded-Host;
  косметика, на доставку не влияет.
- 13 старых тестовых/демо-учёток в auth.users (список — в хронологии выше) —
  решить отдельно: удалить или оставить как демо пилота.

## Откат (если понадобится)

`gh workflow run auth-smtp --ref <ветка> -f mode=rollback -f
backup_name=auth-smtp-20261206T075027Z` — вернёт .env к состоянию до раунда 3
(AUTOCONFIRM=true, внутренний supabase-mail). Плюс убрать `location =
/auth/confirmed` из nginx (бэкап `/etc/nginx/sites-enabled/
coffee-passport-domain.bak-auth-confirmed`) и `rm
/var/www/coffee-passport/auth-confirmed.html`.

## Что учесть при включении AUTOCONFIRM=false

- Существующие пользователи не затронуты (у них `email_confirmed_at` уже проставлен).
- Бариста и verify-учётки создаются через admin API с `email_confirm: true` — не затронуты.
- `NEXT_PUBLIC_PILOT_DEMO_ENABLED` на проде не задан — DevRoleSwitcher скрыт, его
  авто-регистрация демо-учёток не используется.
- UX регистрации: `signUpWithPassword` не передаёт `emailRedirectTo` и сразу редиректит
  на `/loyalty`; без сессии (письмо не подтверждено) пользователь попадёт на форму входа
  без явного «проверьте почту». Ссылка из письма ведёт на SITE_URL (`/auth/confirmed`,
  статика на nginx): implicit-фрагмент (#access_token) страница показывает как «почта
  подтверждена», `?code` (PKCE из приложения) пробрасывает в `/auth/callback`. PKCE-код,
  открытый в ДРУГОМ браузере (не том, где была регистрация), не обменяется — email при
  этом подтверждён, вход работает. Полноценное решение — шаблон письма с
  `{{ .TokenHash }}` + verifyOtp-роут в app (отдельная задача для app-кода).
- Шаблоны писем — дефолтные gotrue (английские). Русские шаблоны — отдельная задача
  (`MAILER_TEMPLATES_*` + файлы на сервере).
