#!/usr/bin/env python3
"""SMTP-релей DashaMail для Supabase Auth (gotrue) на проде + обязательное подтверждение email.

Запускается на сервере из workflow auth-smtp (локальный ssh закрыт, CLAUDE.md «Деплой»).

  inspect — только чтение: маппинг GOTRUE_* -> .env в compose, mailer/SMTP-ключи .env и
            env контейнера auth (user/pass маскируются), статус контейнера, хвост логов,
            флаг NEXT_PUBLIC_PILOT_DEMO_ENABLED приложения.
  backup  — копия .env и compose-файлов в /opt/coffee-passport/backups/auth-smtp-<UTC>/.
  apply   — backup + запись SMTP-конфига DashaMail и MAILER_AUTOCONFIRM=false в .env +
            recreate ТОЛЬКО контейнера auth (docker compose up -d --no-deps auth) +
            сверка env контейнера. Порт — argv[2] (по умолчанию 465, SSL; 2525 — STARTTLS).

user/pass для apply приходят JSON по stdin: {"smtp_user": "...", "smtp_pass": "..."}.
Значения user/pass нигде не печатаются (сверка — только OK/MISMATCH).

Имена ключей в .env определяются маппингом compose (GOTRUE_SMTP_HOST: ${SMTP_HOST} ->
пишем SMTP_HOST); если auth-сервис подключает .env через env_file — пишем имена GOTRUE_*.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

SUPABASE_DIR = Path('/opt/coffee-passport/supabase')
APP_ENV_FILE = Path('/opt/coffee-passport/app/.env.local')
ENV_FILE = SUPABASE_DIR / '.env'
BACKUP_ROOT = Path('/opt/coffee-passport/backups')
COMPOSE_FILES = ['docker-compose.yml', 'docker-compose.local.yml']
COMPOSE = ['docker', 'compose'] + [arg for name in COMPOSE_FILES for arg in ('-f', name)]

SMTP_HOST = 'smtps.dashasender.ru'
SMTP_ADMIN_EMAIL = 'noreply@coffeepassport.ru'
SMTP_SENDER_NAME = 'Кофейный паспорт'

CORE_KEYS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS',
             'SMTP_ADMIN_EMAIL', 'SMTP_SENDER_NAME', 'MAILER_AUTOCONFIRM']
# Пишется, только если compose его пробрасывает или .env подключён через env_file.
OPTIONAL_KEYS = ['MAILER_AUTOCONFIRM_SIGNUP']
SECRET_LOGICAL = {'SMTP_USER', 'SMTP_PASS'}
INTERESTING = re.compile(r'MAILER|SMTP')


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
    logical = key[len('GOTRUE_'):] if key.startswith('GOTRUE_') else key
    if logical in SECRET_LOGICAL:
        return '***set***' if value else '<empty>'
    return value


def read_env_lines():
    return ENV_FILE.read_text().splitlines()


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


def print_container_env(inspect_data):
    for line in inspect_data['Config']['Env']:
        key, _, value = line.partition('=')
        if INTERESTING.search(key):
            print(f'  {key}={mask_value(key, value)}')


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
    print('== compose: маппинг GOTRUE_* -> .env')
    for key in CORE_KEYS + OPTIONAL_KEYS:
        target = mapping[key] or ('env_file (.env целиком)' if env_file else 'NOT MAPPED')
        print(f'  GOTRUE_{key} -> {target}')
    print('== .env (только MAILER/SMTP-ключи, секреты маскированы)')
    for line in read_env_lines():
        key, sep, value = line.partition('=')
        if sep and INTERESTING.search(key):
            print(f'  {key}={mask_value(key, value)}')
    cid = container_id()
    data = docker_inspect(cid)
    state = data['State']
    print('== контейнер auth')
    print(f'  image: {data["Config"]["Image"]}')
    print(f'  status: {state["Status"]}, started: {state["StartedAt"]}, '
          f'restarts: {data["RestartCount"]}')
    if 'Health' in state:
        print(f'  health: {state["Health"]["Status"]}')
    print('== env контейнера (только MAILER/SMTP, секреты маскированы)')
    print_container_env(data)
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
    sys.stdout.write(logs.stdout)
    sys.stderr.write(logs.stderr)


def cmd_backup():
    do_backup()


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
    }
    if 'MAILER_AUTOCONFIRM_SIGNUP' in desired:
        expected['GOTRUE_MAILER_AUTOCONFIRM_SIGNUP'] = 'false'
    ok = True
    print('== сверка env контейнера auth:')
    for key, want in expected.items():
        got = env.get(key)
        if key in ('GOTRUE_SMTP_USER', 'GOTRUE_SMTP_PASS'):
            match = got == want
            print(f'  {key}: {"OK (совпал, значение скрыто)" if match else "MISMATCH"}')
        else:
            match = got == want
            print(f'  {key}={got!r}: {"OK" if match else f"MISMATCH (ожидалось {want!r})"}')
        ok = ok and match
    if not ok:
        fail('env контейнера не совпал с ожиданием — см. выше')
    print('APPLY OK')


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ('inspect', 'backup', 'apply'):
        fail('usage: auth-smtp.py inspect|backup|apply [smtp_port]')
    mode = sys.argv[1]
    if mode == 'inspect':
        cmd_inspect()
    elif mode == 'backup':
        cmd_backup()
    else:
        port = sys.argv[2] if len(sys.argv) > 2 else '465'
        if not re.fullmatch(r'[0-9]{2,5}', port):
            fail('smtp_port: 2–5 цифр')
        cmd_apply(port)


if __name__ == '__main__':
    main()
