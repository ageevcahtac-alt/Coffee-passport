#!/usr/bin/env python3
"""SMTP-релей DashaMail для Supabase Auth (gotrue) на проде + обязательное подтверждение email.

Запускается на сервере из workflow auth-smtp (локальный ssh закрыт, CLAUDE.md «Деплой»).

  inspect — только чтение: маппинг GOTRUE_* -> .env в compose, mailer/SMTP-ключи .env и
            env контейнера auth (user/pass маскируются), статус контейнера, хвост логов,
            флаг NEXT_PUBLIC_PILOT_DEMO_ENABLED приложения.
  backup  — копия .env и compose-файлов в /opt/coffee-passport/backups/auth-smtp-<UTC>/.
  apply   — backup + запись SMTP-конфига DashaMail, MAILER_AUTOCONFIRM=false,
            MAILER_URLPATHS_*=/supabase/auth/v1/verify (префикс /supabase обязателен —
            gotrue строит ссылки из писем как origin(API_EXTERNAL_URL)+URLPath) и
            SITE_URL=/auth/confirmed (лендинг после /verify, статика на nginx) в .env +
            recreate ТОЛЬКО контейнера auth (docker compose up -d --no-deps auth) +
            сверка env контейнера. Порт — argv[2] (по умолчанию 465, SSL; 2525 — STARTTLS).
  smoke   — сквозная проверка SMTP без владельца: временная учётка (admin API,
            email_confirm) → /auth/v1/recover (письмо уходит через настроенный релей) →
            строки mail/smtp/error в логах auth → прямое SMTP-письмо теми же кредами, что
            видит контейнер (ответ релея с id письма) → учётка удалена. argv[2] — run id.
  probe   — сетевая диагностика (только чтение): DNS smtps.dashasender.ru, TCP-connect к
            465/2525/587/25 + контрольные TCP к 443 и другим SMTP-хостам — отличить
            «закрыты SMTP-порты наружу» от «хост недоступен».
  logs    — хвост логов auth (последние 60 строк за since, по умолчанию 15m) через scrub
            секретов — для шага workflow «auth logs после apply».
  rollback — восстановить .env из бэкапа /opt/coffee-passport/backups/<argv[2]>/supabase.env
            (по умолчанию — самый ранний auth-smtp-*) и recreate ТОЛЬКО auth. Состояние —
            содержимое выбранного бэкапа; GOTRUE_MAILER_AUTOCONFIRM сверяется со значением
            из него (бэкапы после apply содержат false — это валидно).

user/pass для apply приходят JSON по stdin: {"smtp_user": "...", "smtp_pass": "..."}.
Значения user/pass нигде не печатаются (сверка — только OK/MISMATCH); smoke читает креды
из env контейнера auth и наружу не выводит.

Имена ключей в .env определяются маппингом compose (GOTRUE_SMTP_HOST: ${SMTP_HOST} ->
пишем SMTP_HOST); если auth-сервис подключает .env через env_file — пишем имена GOTRUE_*.
"""
import json
import os
import re
import secrets
import shutil
import smtplib
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

SUPABASE_DIR = Path('/opt/coffee-passport/supabase')
APP_ENV_FILE = Path('/opt/coffee-passport/app/.env.local')
ENV_FILE = SUPABASE_DIR / '.env'
BACKUP_ROOT = Path('/opt/coffee-passport/backups')
COMPOSE_FILES = ['docker-compose.yml', 'docker-compose.local.yml']
COMPOSE = ['docker', 'compose'] + [arg for name in COMPOSE_FILES for arg in ('-f', name)]

SMTP_HOST = 'smtps.dashasender.ru'
SMTP_ADMIN_EMAIL = 'noreply@coffeepassport.ru'
SMTP_SENDER_NAME = 'Кофейный паспорт'
# Ссылки из писем gotrue строит как origin(API_EXTERNAL_URL) + URLPath — без учёта
# префикса /supabase, который nginx срезает перед envoy. Поэтому URLPath должен
# включать /supabase сам, иначе ссылка из письма уходит в Next.js и даёт 404
# (диагностика 2026-12-06: email_confirmed_at не проставлялся, verify не доходил
# до gotrue). Через /supabase/auth/v1/verify запрос проходит nginx -> envoy ->
# gotrue /verify без apikey.
MAILER_URLPATH = '/supabase/auth/v1/verify'
# Куда gotrue редиректит после /verify: успех — #access_token=... (implicit) или
# ?code=... (PKCE), ошибка — #error=.... Статическая страница на nginx
# (deploy/timeweb/auth-confirmed.html): implicit показывает «почта подтверждена»,
# ?code передаёт в /auth/callback приложения, #error — «ссылка недействительна».
SITE_URL = 'https://coffeepassport.ru/auth/confirmed'

CORE_KEYS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS',
             'SMTP_ADMIN_EMAIL', 'SMTP_SENDER_NAME', 'MAILER_AUTOCONFIRM',
             'MAILER_URLPATHS_INVITE', 'MAILER_URLPATHS_CONFIRMATION',
             'MAILER_URLPATHS_RECOVERY', 'MAILER_URLPATHS_EMAIL_CHANGE',
             'SITE_URL']
# Пишется, только если compose его пробрасывает или .env подключён через env_file.
OPTIONAL_KEYS = ['MAILER_AUTOCONFIRM_SIGNUP']
SECRET_LOGICAL = {'SMTP_USER', 'SMTP_PASS'}
# Маскирование по ИМЕНИ переменной: маппинг compose может дать произвольное имя
# (напр. DASHAMAIL_SMTP_USER), точного совпадения с SMTP_USER/PASS мало (ревью PR #198).
SECRET_NAME = re.compile(r'USER|PASS|SECRET|TOKEN|KEY')
INTERESTING = re.compile(r'MAILER|SMTP|SITE_URL')


def fail(message):
    print(f'ERROR: {message}')
    sys.exit(1)


def compose_texts():
    texts = []
    for name in COMPOSE_FILES:
        path = SUPABASE_DIR / name
        if path.exists():
            texts.append(path.read_text())
    return texts


def build_mapping(texts):
    """GOTRUE_<K>: ${NAME} / - GOTRUE_<K>=${NAME} -> NAME (по обоим compose-файлам)."""
    blob = '\n'.join(texts)
    mapping = {}
    for key in CORE_KEYS + OPTIONAL_KEYS:
        match = re.search(
            r'GOTRUE_' + key + r'\s*[:=]\s*\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-[^}]*)?\}', blob)
        mapping[key] = match.group(1) if match else None
    return mapping


def auth_uses_env_file(texts):
    """Сервис auth подключает .env целиком через env_file (тогда работают имена GOTRUE_*)."""
    for text in texts:
        block = re.search(r'(?ms)^  auth:\n(.*?)(?=^  \S|\Z)', text)
        if block and re.search(r'(?m)^\s+env_file:', block.group(1)):
            return True
    return False


def resolve_names(mapping, env_file, keys):
    names, unmappable = {}, []
    for key in keys:
        name = mapping.get(key) or ('GOTRUE_' + key if env_file else None)
        if name:
            names[key] = name
        else:
            unmappable.append(key)
    return names, unmappable


def mask_value(key, value):
    if SECRET_NAME.search(key):
        return '***set***' if value else '<empty>'
    return value


def secret_values(env):
    """Значения всех секретных по имени переменных — вырезать из любого вывода,
    где бы они ни всплыли (логи контейнера, нестандартные имена, свободный текст
    ошибок и ответов релея). Любые непустые, без фильтра длины (ревью PR #198, р.2)."""
    return {v for k, v in env.items() if SECRET_NAME.search(k) and v}


def scrub(text, values):
    for value in sorted(values, key=len, reverse=True):
        text = text.replace(value, '***')
    return text


def read_env_lines():
    return ENV_FILE.read_text().splitlines()


def read_env_file(path):
    env = {}
    for line in path.read_text().splitlines():
        key, sep, value = line.partition('=')
        if sep and not key.lstrip().startswith('#'):
            env[key.strip()] = value.strip().strip('"').strip("'")
    return env


def container_id():
    result = subprocess.run(COMPOSE + ['ps', '-q', 'auth'], cwd=SUPABASE_DIR,
                            capture_output=True, text=True)
    cid = result.stdout.strip()
    if result.returncode != 0 or not cid:
        fail(f'не удалось получить id контейнера auth: {result.stderr.strip()}')
    return cid


def docker_inspect(cid):
    result = subprocess.run(['docker', 'inspect', cid], capture_output=True, text=True)
    if result.returncode != 0:
        fail(f'docker inspect auth failed: {result.stderr.strip()}')
    return json.loads(result.stdout)[0]


def container_env(cid, name):
    """Одно значение env контейнера; наружу не печатается."""
    result = subprocess.run(['docker', 'exec', cid, 'printenv', name],
                            capture_output=True, text=True)
    return result.stdout.strip() if result.returncode == 0 else ''


def print_container_env(inspect_data, secrets=frozenset()):
    for line in inspect_data['Config']['Env']:
        key, _, value = line.partition('=')
        if INTERESTING.search(key):
            # scrub и по имени ключа: секрет может оказаться в имени переменной.
            print(f'  {scrub(key, secrets)}={scrub(mask_value(key, value), secrets)}')


def do_backup():
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    dest = BACKUP_ROOT / f'auth-smtp-{stamp}'
    suffix = 2
    while dest.exists():
        dest = BACKUP_ROOT / f'auth-smtp-{stamp}-{suffix}'
        suffix += 1
    dest.mkdir(mode=0o700, parents=True)
    shutil.copy2(ENV_FILE, dest / 'supabase.env')
    for name in COMPOSE_FILES:
        src = SUPABASE_DIR / name
        if src.exists():
            shutil.copy2(src, dest / name)
    print(f'BACKUP={dest}')
    return dest


def cmd_inspect():
    texts = compose_texts()
    mapping = build_mapping(texts)
    env_file = auth_uses_env_file(texts)
    cid = container_id()
    data = docker_inspect(cid)
    # Значения секретов (из .env и env контейнера) вырезаем из всего вывода ниже.
    container_map = dict(line.partition('=')[::2] for line in data['Config']['Env'])
    secret_vals = secret_values(read_env_file(ENV_FILE)) | secret_values(container_map)
    print('== compose: маппинг GOTRUE_* -> .env')
    for key in CORE_KEYS + OPTIONAL_KEYS:
        target = mapping[key] or ('env_file (.env целиком)' if env_file else 'NOT MAPPED')
        print(f'  GOTRUE_{key} -> {target}')
    print('== .env (только MAILER/SMTP/SITE_URL-ключи, секреты маскированы)')
    for line in read_env_lines():
        key, sep, value = line.partition('=')
        if sep and INTERESTING.search(key):
            print(f'  {scrub(key, secret_vals)}={scrub(mask_value(key, value), secret_vals)}')
    state = data['State']
    print('== контейнер auth')
    print(f'  image: {data["Config"]["Image"]}')
    print(f'  status: {state["Status"]}, started: {state["StartedAt"]}, '
          f'restarts: {data["RestartCount"]}')
    if 'Health' in state:
        print(f'  health: {state["Health"]["Status"]}')
    print('== env контейнера (только MAILER/SMTP/SITE_URL, секреты маскированы)')
    print_container_env(data, secret_vals)
    print('== app .env.local')
    pilot = '<unset>'
    if APP_ENV_FILE.exists():
        for line in APP_ENV_FILE.read_text().splitlines():
            key, sep, value = line.partition('=')
            if sep and key.strip() == 'NEXT_PUBLIC_PILOT_DEMO_ENABLED':
                pilot = value.strip()
    print(f'  NEXT_PUBLIC_PILOT_DEMO_ENABLED={pilot}')
    print('== auth logs (последние 30 строк)')
    logs = subprocess.run(['docker', 'logs', '--tail', '30', cid],
                          capture_output=True, text=True)
    sys.stdout.write(scrub(logs.stdout, secret_vals))
    sys.stderr.write(scrub(logs.stderr, secret_vals))


def cmd_backup():
    do_backup()


def cmd_logs(since):
    """Хвост логов auth через scrub секретов — шаг workflow после apply (ревью PR #198, р.2)."""
    if not re.fullmatch(r'[0-9]{1,4}[smh]', since):
        fail('logs: since в формате 30s/15m/2h')
    cid = container_id()
    container_map = dict(line.partition('=')[::2] for line in docker_inspect(cid)['Config']['Env'])
    secret_vals = secret_values(read_env_file(ENV_FILE)) | secret_values(container_map)
    logs = subprocess.run(['docker', 'logs', '--since', since, cid],
                          capture_output=True, text=True)
    out = '\n'.join((logs.stdout + logs.stderr).splitlines()[-60:])
    sys.stdout.write(scrub(out, secret_vals) + '\n')


def cmd_apply(port):
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        fail('stdin: ожидался JSON {"smtp_user", "smtp_pass"}')
    user, password = payload.get('smtp_user', ''), payload.get('smtp_pass', '')
    if not user or not password:
        fail('smtp_user/smtp_pass пустые')

    do_backup()

    texts = compose_texts()
    mapping = build_mapping(texts)
    env_file = auth_uses_env_file(texts)

    desired = {
        'SMTP_HOST': SMTP_HOST,
        'SMTP_PORT': port,
        'SMTP_USER': user,
        'SMTP_PASS': password,
        'SMTP_ADMIN_EMAIL': SMTP_ADMIN_EMAIL,
        'SMTP_SENDER_NAME': SMTP_SENDER_NAME,
        'MAILER_AUTOCONFIRM': 'false',
        'MAILER_URLPATHS_INVITE': MAILER_URLPATH,
        'MAILER_URLPATHS_CONFIRMATION': MAILER_URLPATH,
        'MAILER_URLPATHS_RECOVERY': MAILER_URLPATH,
        'MAILER_URLPATHS_EMAIL_CHANGE': MAILER_URLPATH,
        'SITE_URL': SITE_URL,
    }
    if mapping.get('MAILER_AUTOCONFIRM_SIGNUP') or env_file:
        desired['MAILER_AUTOCONFIRM_SIGNUP'] = 'false'

    names, unmappable = resolve_names(mapping, env_file, list(desired))
    if unmappable:
        fail('compose не пробрасывает в auth: ' + ', '.join(unmappable) +
             ' — нужна правка compose на сервере')

    # Убираем старые варианты этих ключей (и mapped, и GOTRUE_-имена), чтобы не было дублей.
    drop = set()
    for key in desired:
        drop.update({names[key], key, 'GOTRUE_' + key})
    kept = []
    for line in read_env_lines():
        key, sep, _ = line.partition('=')
        if sep and key.strip() in drop:
            continue
        kept.append(line)
    stamp = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    kept.append(f'# DashaMail SMTP relay + обязательное подтверждение email (auth-smtp, {stamp})')
    for key, value in desired.items():
        kept.append(f'{names[key]}={value}')
    tmp = ENV_FILE.with_name('.env.tmp-auth-smtp')
    tmp.write_text('\n'.join(kept) + '\n')
    os.chmod(tmp, 0o600)
    os.replace(tmp, ENV_FILE)
    print('== .env обновлён, записаны ключи (значения секретов скрыты):')
    for key in desired:
        shown = '***' if key in SECRET_LOGICAL else desired[key]
        print(f'  {names[key]}={shown}')

    result = subprocess.run(COMPOSE + ['up', '-d', '--no-deps', 'auth'], cwd=SUPABASE_DIR,
                            capture_output=True, text=True)
    sys.stdout.write(result.stdout)
    sys.stderr.write(result.stderr)
    if result.returncode != 0:
        fail('docker compose up -d --no-deps auth завершился с ошибкой')

    time.sleep(3)
    cid = container_id()
    data = docker_inspect(cid)
    if data['State']['Status'] != 'running':
        fail(f'контейнер auth не running: {data["State"]["Status"]}')
    env = dict(line.partition('=')[::2] for line in data['Config']['Env'])

    expected = {
        'GOTRUE_SMTP_HOST': SMTP_HOST,
        'GOTRUE_SMTP_PORT': port,
        'GOTRUE_SMTP_USER': user,
        'GOTRUE_SMTP_PASS': password,
        'GOTRUE_SMTP_ADMIN_EMAIL': SMTP_ADMIN_EMAIL,
        'GOTRUE_SMTP_SENDER_NAME': SMTP_SENDER_NAME,
        'GOTRUE_MAILER_AUTOCONFIRM': 'false',
        'GOTRUE_MAILER_URLPATHS_INVITE': MAILER_URLPATH,
        'GOTRUE_MAILER_URLPATHS_CONFIRMATION': MAILER_URLPATH,
        'GOTRUE_MAILER_URLPATHS_RECOVERY': MAILER_URLPATH,
        'GOTRUE_MAILER_URLPATHS_EMAIL_CHANGE': MAILER_URLPATH,
        'GOTRUE_SITE_URL': SITE_URL,
    }
    if 'MAILER_AUTOCONFIRM_SIGNUP' in desired:
        expected['GOTRUE_MAILER_AUTOCONFIRM_SIGNUP'] = 'false'
    ok = True
    print('== сверка env контейнера auth:')
    for key, want in expected.items():
        got = env.get(key)
        match = got == want
        if key in ('GOTRUE_SMTP_USER', 'GOTRUE_SMTP_PASS'):
            print(f'  {key}: {"OK (совпал, значение скрыто)" if match else "MISMATCH"}')
        else:
            print(f'  {key}={got!r}: {"OK" if match else f"MISMATCH (ожидалось {want!r})"}')
        ok = ok and match
    if not ok:
        fail('env контейнера не совпал с ожиданием — см. выше')
    print('APPLY OK')


def supabase_call(method, url, body=None, token=None, headers=None):
    hdrs = {'Content-Type': 'application/json'}
    if token:
        hdrs.update({'apikey': token, 'Authorization': 'Bearer ' + token})
    if headers:
        hdrs.update(headers)
    data = None if body is None else json.dumps(body).encode()
    try:
        with urlopen(Request(url, data=data, method=method, headers=hdrs), timeout=30) as resp:
            raw = resp.read()
            return resp.status, (json.loads(raw) if raw else None)
    except HTTPError as error:
        return error.code, error.read().decode(errors='replace')[:300]


def cmd_smoke(run_id):
    """Письмо восстановления через настроенный релей + прямой SMTP-сеанс кредами контейнера."""
    app = read_env_file(APP_ENV_FILE)
    base = app['NEXT_PUBLIC_SUPABASE_URL'].rstrip('/')
    service = app['SUPABASE_SERVICE_ROLE_KEY']
    anon = app['NEXT_PUBLIC_SUPABASE_ANON_KEY']
    cid = container_id()
    host = container_env(cid, 'GOTRUE_SMTP_HOST')
    port = container_env(cid, 'GOTRUE_SMTP_PORT')
    user = container_env(cid, 'GOTRUE_SMTP_USER')
    password = container_env(cid, 'GOTRUE_SMTP_PASS')
    sender = container_env(cid, 'GOTRUE_SMTP_ADMIN_EMAIL')
    if not all([host, port, user, password, sender]):
        fail('auth-контейнер без SMTP-конфига — сначала apply')
    # Всё, что smoke печатает из внешних текстов (логи auth, ответы релея, тела
    # ошибок API), прогоняется через scrub: секрет может всплыть в свободном
    # тексте без имени переменной (ревью PR #198, раунд 2). Имя secret_vals —
    # чтобы не затенять модуль secrets (token_hex ниже).
    container_map = dict(line.partition('=')[::2] for line in docker_inspect(cid)['Config']['Env'])
    secret_vals = (secret_values(app) | secret_values(read_env_file(ENV_FILE))
                   | secret_values(container_map))
    print(f'== релей из env контейнера: {host}:{port} (user/pass не печатаются)')

    email = f'auth-smtp-smoke-{run_id}@example.com'
    failed = False
    status, user_obj = supabase_call('POST', base + '/auth/v1/admin/users',
                                     {'email': email, 'password': 'Sm' + secrets.token_hex(12) + '!a',
                                      'email_confirm': True}, token=service)
    print(f'temp user -> HTTP {status}')
    if status >= 300 or not isinstance(user_obj, dict):
        fail(f'не удалось создать временную учётку: HTTP {status}')
    since = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    try:
        status, body = supabase_call('POST', base + '/auth/v1/recover', {'email': email}, token=anon)
        print(f'POST /auth/v1/recover -> HTTP {status}'
              + (f' {scrub(str(body), secret_vals)}' if status >= 300 else ''))
        failed = failed or status >= 300
        time.sleep(3)
        logs = subprocess.run(COMPOSE + ['logs', '--no-color', '--since', since, 'auth'],
                              cwd=SUPABASE_DIR, capture_output=True, text=True).stdout
        mail_lines = [line for line in logs.splitlines()
                      if any(w in line.lower() for w in ('mail', 'smtp', 'recover', '"level":"error"'))]
        for line in mail_lines:
            print('auth log:', scrub(line[:400], secret_vals))
        if any('"level":"error"' in line or 'error' in line.lower() for line in mail_lines):
            print('FAIL в логах auth есть ошибки отправки')
            failed = True

        # Прямой сеанс к тем же серверу теми же кредами — виден сырой ответ релея.
        if port == '465':
            smtp = smtplib.SMTP_SSL(host, int(port), timeout=30)
        else:
            smtp = smtplib.SMTP(host, int(port), timeout=30)
            smtp.starttls()
        with smtp:
            smtp.login(user, password)
            print('SMTP login ok')
            body_text = (f'From: {sender}\r\nTo: {email}\r\nSubject: Coffee Passport SMTP smoke\r\n'
                         'MIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n'
                         f'Автотест workflow auth-smtp, run {run_id}.')
            code, _ = smtp.mail(sender)
            if code >= 300:
                raise smtplib.SMTPException(f'MAIL FROM {code}')
            code, reply = smtp.rcpt(email)
            if code >= 300:
                # Отказ получателя = письмо не ушло; «SMOKE OK» после этого — ложный
                # (ревью PR #198). Фатально, с ответом релея в причину.
                print(f'SMTP RCPT -> {code} '
                      f'{scrub(reply.decode(errors="replace"), secret_vals) if reply else ""}: '
                      'релей отклонил получателя — письмо не отправлено')
                failed = True
            else:
                code, reply = smtp.data(body_text.encode())
                print(f'SMTP DATA -> {code} '
                      f'{scrub(reply.decode(errors="replace"), secret_vals) if reply else ""}')
                if code != 250:
                    failed = True
    finally:
        uid = user_obj.get('id')
        status, _ = supabase_call('DELETE', f'{base}/auth/v1/admin/users/{uid}', token=service)
        print(f'cleanup DELETE temp user -> HTTP {status}')
        status, _ = supabase_call('GET', f'{base}/auth/v1/admin/users/{uid}', token=service)
        print(f'cleanup: GET temp user -> HTTP {status} (404 = удалена)')
        failed = failed or status != 404
    if failed:
        fail('smoke не пройден — см. выше')
    print('SMOKE OK')


def cmd_probe():
    import socket

    def tcp(host, port, banner=False, ipv4=False):
        start = time.time()
        try:
            if ipv4:
                infos = [i for i in socket.getaddrinfo(host, port, socket.AF_INET)
                         if i[1] == socket.SOCK_STREAM]
                if not infos:
                    print(f'  TCP {host}:{port} FAIL: нет A-записи')
                    return
                sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                sock.settimeout(10)
                sock.connect(infos[0][4])
            else:
                sock = socket.create_connection((host, port), timeout=10)
            note = ''
            if banner:
                sock.settimeout(5)
                try:
                    note = f' banner={sock.recv(100)[:80]!r}'
                except OSError:
                    note = ' banner=<нет за 5с>'
            sock.close()
            print(f'  TCP {host}:{port} OK ({time.time() - start:.1f}s){note}')
        except OSError as error:
            print(f'  TCP {host}:{port} FAIL ({time.time() - start:.1f}s): '
                  f'{type(error).__name__} {error}')

    print('== DNS')
    try:
        addrs = sorted({info[4][0] for info in socket.getaddrinfo(SMTP_HOST, None)})
        print(f'  {SMTP_HOST} -> {addrs}')
    except OSError as error:
        print(f'  DNS FAIL {SMTP_HOST}: {error}')
    print('== TCP до релея DashaMail')
    for port in (465, 2525, 587, 25):
        tcp(SMTP_HOST, port, banner=True)
    tcp(SMTP_HOST, 443)
    print('== контроль: прочие SMTP-хосты, только IPv4 (connect)')
    for host in ('smtp.yandex.ru', 'smtp.mail.ru'):
        tcp(host, 465, ipv4=True)
        tcp(host, 587, ipv4=True)
    print('== контроль: обычный egress')
    tcp('coffeepassport.ru', 443)
    tcp('github.com', 443)
    print('== локальный firewall (read-only)')
    for cmd in (['iptables', '-L', 'OUTPUT', '-n', '-v'],
                ['iptables', '-L', 'INPUT', '-n', '-v'],
                ['nft', 'list', 'ruleset']):
        try:
            result = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
            out = (result.stdout + result.stderr).strip()
            print(f'  $ {" ".join(cmd)}')
            for line in out.splitlines()[:25]:
                print(f'    {line}')
        except (OSError, subprocess.TimeoutExpired) as error:
            print(f'  $ {" ".join(cmd)} -> {type(error).__name__}: {error}')


def cmd_rollback(backup_name):
    if backup_name:
        if not re.fullmatch(r'auth-smtp-[0-9T]+Z(-[0-9]+)?', backup_name):
            fail('backup_name: ожидается auth-smtp-<UTC-метка>')
        src = BACKUP_ROOT / backup_name / 'supabase.env'
    else:
        backups = list(BACKUP_ROOT.glob('auth-smtp-*/supabase.env'))
        if not backups:
            fail('бэкапы auth-smtp-* не найдены')
        # Самый ранний — по mtime каталога бэкапа, при равенстве — по имени:
        # лексикографически '...Z-2/...' < '...Z/...' ('-' < '/'), и сортировка
        # путей выбирала более поздний бэкап (ревью PR #198, раунд 2).
        backups.sort(key=lambda p: (p.parent.stat().st_mtime, p.parent.name))
        src = backups[0]
    if not src.exists():
        fail(f'бэкап не найден: {src}')
    print(f'== rollback из {src.parent}')
    shutil.copy2(src, ENV_FILE)
    os.chmod(ENV_FILE, 0o600)
    result = subprocess.run(COMPOSE + ['up', '-d', '--no-deps', 'auth'], cwd=SUPABASE_DIR,
                            capture_output=True, text=True)
    sys.stdout.write(result.stdout)
    sys.stderr.write(result.stderr)
    if result.returncode != 0:
        fail('docker compose up -d --no-deps auth завершился с ошибкой')
    time.sleep(3)
    data = docker_inspect(container_id())
    if data['State']['Status'] != 'running':
        fail(f'контейнер auth не running: {data["State"]["Status"]}')
    env = dict(line.partition('=')[::2] for line in data['Config']['Env'])
    print('== env контейнера после rollback:')
    print_container_env(data)
    # Ожидание — из восстановленного бэкапа, а не константа: бэкапы после apply
    # содержат AUTOCONFIRM=false, и это валидное состояние (ревью PR #198).
    mapping = build_mapping(compose_texts())
    name = mapping.get('MAILER_AUTOCONFIRM') or 'GOTRUE_MAILER_AUTOCONFIRM'
    expected = read_env_file(ENV_FILE).get(name)
    got = env.get('GOTRUE_MAILER_AUTOCONFIRM')
    if expected is None:
        print(f'== GOTRUE_MAILER_AUTOCONFIRM: ключа {name} в бэкапе нет — сверка пропущена')
    elif got != expected:
        fail(f'GOTRUE_MAILER_AUTOCONFIRM={got!r} после rollback != {expected!r} '
             'из восстановленного бэкапа — проверить вручную')
    else:
        print(f'== GOTRUE_MAILER_AUTOCONFIRM={got!r} — совпал с бэкапом')
    print('ROLLBACK OK')


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ('inspect', 'backup', 'apply', 'smoke', 'probe',
                                                'rollback', 'logs'):
        fail('usage: auth-smtp.py inspect|backup|apply [smtp_port]|smoke <run_id>|probe'
             '|rollback [backup_name]|logs [since]')
    os.umask(0o077)
    mode = sys.argv[1]
    if mode == 'inspect':
        cmd_inspect()
    elif mode == 'backup':
        cmd_backup()
    elif mode == 'probe':
        cmd_probe()
    elif mode == 'logs':
        cmd_logs(sys.argv[2] if len(sys.argv) > 2 else '15m')
    elif mode == 'rollback':
        cmd_rollback(sys.argv[2] if len(sys.argv) > 2 else '')
    elif mode == 'smoke':
        cmd_smoke(sys.argv[2] if len(sys.argv) > 2 else 'local')
    else:
        port = sys.argv[2] if len(sys.argv) > 2 else '465'
        if not re.fullmatch(r'[0-9]{2,5}', port):
            fail('smtp_port: 2–5 цифр')
        cmd_apply(port)


if __name__ == '__main__':
    main()
