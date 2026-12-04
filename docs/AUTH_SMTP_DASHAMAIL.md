# SMTP-релей DashaMail для Supabase Auth + обязательное подтверждение email

Статус на 2026-12-04: **подготовлено и применено, затем откачено — внешний блокер Timeweb**
(исходящие SMTP-порты закрыты на уровне сети хостера). Прод в исходном состоянии,
регистрация работает как раньше. Процедура продолжения — ниже.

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

## Как продолжить (после открытия портов владельцем)

1. Владелец: тикет в Timeweb — открыть исходящие TCP 465/2525 (и 587/25) на VPS
   147.45.102.186 (стандартная антиспам-блокировка, снимают по запросу).
2. `gh workflow run auth-smtp --ref <ветка> -f mode=probe` — TCP 465/2525 должны стать OK.
3. `-f mode=apply -f smtp_port=465` (при таймауте — 2525).
4. `-f mode=smoke` — recover-письмо через релей + прямой SMTP-сеанс (ответ 250 с id письма).
5. Живой тест с ящиком владельца: регистрация → письмо (не в спам) → ссылка →
   `email_confirmed_at` в `auth.users`; вход до подтверждения — отказ, после — успех;
   сброс пароля — письмо через тот же релей.
6. Если всё зелёное — мерж PR с этим документом (мержит владелец).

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
