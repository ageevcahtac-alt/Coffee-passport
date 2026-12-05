# SMTP-релей DashaMail для Supabase Auth + обязательное подтверждение email

Статус на 2026-12-05: **порты Timeweb открыты, apply прошёл, но DashaMail отклонил
SMTP-креды (535 5.7.1) — откачено**. Прод в исходном состоянии, регистрация работает
как раньше. Блокер: значения `DASHAMAIL_SMTP_USER` / `DASHAMAIL_SMTP_PASS` в GitHub
Secrets не принимаются релеем — проверить в кабинете DashaMail. Процедура продолжения —
ниже.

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

## Как продолжить (после исправления кредов владельцем)

1. Владелец: сверить `DASHAMAIL_SMTP_USER` / `DASHAMAIL_SMTP_PASS` в GitHub Secrets
   с кабинетом DashaMail: логин SMTP (обычно полный email аккаунта), пароль (у
   DashaMail может быть отдельный пароль для SMTP/API, не совпадающий с паролем
   кабинета), SMTP-доступ включён, нет IP-фильтра. Обновить секреты.
2. `gh workflow run auth-smtp --ref <ветка> -f mode=apply -f smtp_port=465`
   (probe можно пропустить — egress уже открыт; при таймауте — 2525).
3. `-f mode=smoke` — временная учётка + recover через релей + прямой SMTP-сеанс:
   поймает 535 без ящика владельца (именно smoke-эквивалент не был прогнан до
   живого теста 2026-12-05 — в следующий раз smoke сразу после apply).
4. Живой тест с ящиком владельца: signup `evgeniusageev@yandex.com` заново (учётка
   не сохранилась — см. хронологию п.5) → письмо (не в спам) → ссылка →
   `email_confirmed_at` в `auth.users`; вход до подтверждения — отказ, после — успех;
   сброс пароля — письмо через тот же релей.
5. Если всё зелёное — мерж PR с этим документом (мержит владелец).

## Что учесть при включении AUTOCONFIRM=false

- Существующие пользователи не затронуты (у них `email_confirmed_at` уже проставлен).
- Бариста и verify-учётки создаются через admin API с `email_confirm: true` — не затронуты.
- `NEXT_PUBLIC_PILOT_DEMO_ENABLED` на проде не задан — DevRoleSwitcher скрыт, его
  авто-регистрация демо-учёток не используется.
- UX регистрации: `signUpWithPassword` не передаёт `emailRedirectTo` и сразу редиректит
  на `/loyalty`; без сессии (письмо не подтверждено) пользователь попадёт на форму входа
  без явного «проверьте почту». Ссылка из письма ведёт на SITE_URL с `?code=` (PKCE) —
  обмен кода на сессию происходит только на `/auth/callback`. Отдельная задача для app-кода.
- Шаблоны писем — дефолтные gotrue (английские). Русские шаблоны — отдельная задача
  (`MAILER_TEMPLATES_*` + файлы на сервере).
