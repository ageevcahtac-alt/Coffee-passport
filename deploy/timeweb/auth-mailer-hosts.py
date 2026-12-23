#!/usr/bin/env python3
"""GOTRUE_MAILER_EXTERNAL_HOSTS для Supabase Auth (gotrue) на проде.

Запускается на сервере из workflow auth-mailer-hosts (локальный ssh закрыт, CLAUDE.md «Деплой»).

  inspect  — только чтение: маппинг GOTRUE_MAILER_EXTERNAL_HOSTS -> .env в compose (или env_file),
             текущее значение ключа в .env и env контейнера auth, статус контейнера.
  apply    — backup (.env + compose в backups/auth-mailer-hosts-<UTC>/) + запись
             GOTRUE_MAILER_EXTERNAL_HOSTS=coffeepassport.ru в .env по маппингу compose.
             Если маппинга нет — apply САМ добавляет строку
             `GOTRUE_MAILER_EXTERNAL_HOSTS: ${MAILER_EXTERNAL_HOSTS}` в environment
             auth-сервиса (идемпотентно; отступы как у соседних; другие сервисы и
             комментарии не трогает), валидирует `docker compose config -q`, при
             ошибке возвращает compose из бэкапа. Факт добавления фиксируется в
             бэкапе (mailer-hosts-compose-added.txt). Далее: сверка, что прочие
             SMTP/MAILER/SITE_URL-ключи .env не изменились (секретные сравниваются
             по значению в памяти, в печать не попадают) + recreate ТОЛЬКО
             контейнера auth + сверка env контейнера. Прежнее состояние ключа
             сохраняется в бэкап.
  rollback — ХИРУРГИЧЕСКИЙ: вернуть прежнее состояние ТОЛЬКО управляемого ключа из
             mailer-hosts-previous.txt бэкапа (SMTP и прочие ключи .env не трогает;
             текущий .env перед откатом копируется в auth-mailer-hosts-pre-rollback-<UTC>).
             Если маппинг-строку добавлял apply — удаляет именно её из compose
             (валидация compose config -q, откат из бэкапа при ошибке). Маппинг,
             существовавший до apply, не трогает. Recreate ТОЛЬКО auth.

Зачем: gotrue логирует «X-Forwarded-Host ... not in GOTRUE_MAILER_EXTERNAL_HOSTS ... will not
be used» (логи 23.12): ссылки в письмах собираются не с тем хостом. nginx передаёт
Host/X-Forwarded-Host = coffeepassport.ru — разрешаем gotrue его использовать.

Имена ключей в .env определяются маппингом compose (GOTRUE_MAILER_EXTERNAL_HOSTS: ${NAME} ->
пишем NAME); если auth-сервис подключает .env через env_file — пишем имя GOTRUE_*.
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
ENV_FILE = SUPABASE_DIR / '.env'
BACKUP_ROOT = Path('/opt/coffee-passport/backups')
COMPOSE_FILES = ['docker-compose.yml', 'docker-compose.local.yml']
COMPOSE = ['docker', 'compose'] + [arg for name in COMPOSE_FILES for arg in ('-f', name)]

EXTERNAL_HOSTS = 'coffeepassport.ru'
KEY = 'MAILER_EXTERNAL_HOSTS'  # логический ключ; имя в .env — по маппингу compose
SECRET_NAME = re.compile(r'USER|PASS|SECRET|TOKEN|KEY|CREDENTIAL|PASSPHRASE|URL|URI|DSN')
# Ключи .env, которые сверяем до/после на идентичность (защита от порчи SMTP-релея).
AUDIT = re.compile(r'MAILER|SMTP|SITE_URL|EXTERNAL_HOSTS')


def fail(message):
    print(f'ERROR: {message}')
    sys.exit(1)


def compose_texts():
    """Тексты compose-файлов БЕЗ комментариев: иначе закомментированный маппинг
    (`# GOTRUE_X: ${Y}`) или закомментированный env_file принимались бы за реальные."""
    texts = []
    for name in COMPOSE_FILES:
        path = SUPABASE_DIR / name
        if path.exists():
            texts.append('\n'.join(line for line in path.read_text().splitlines()
                                   if not line.lstrip().startswith('#')))
    return texts


MAPPING_ENV_NAME = 'MAILER_EXTERNAL_HOSTS'
MAPPING_LINE = f'GOTRUE_{KEY}: ${{{MAPPING_ENV_NAME}}}'


def _read_raw(path):
    """Чтение без нормализации переводов строк (newline='') — CRLF на диске остаётся CRLF."""
    with open(path, 'r', encoding='utf-8', newline='') as f:
        return f.read()


def _write_raw(path, text):
    """Атомарная запись с сохранением переводов строк; tmp-имя уникально (pid)."""
    tmp = path.with_name(f'{path.name}.tmp-mailer-hosts-{os.getpid()}')
    with open(tmp, 'w', encoding='utf-8', newline='') as f:
        f.write(text)
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def _split_lines(text):
    """(lines, newline, trailing): разбиение с сохранением переводов строк исходника."""
    newline = '\r\n' if '\r\n' in text else '\n'
    trailing = newline if text.endswith(('\n', '\r')) else ''
    return text.splitlines(), newline, trailing


def _auth_bounds(lines):
    """(start, end) блока auth-сервиса; None если нет. Заголовок допускает trailing
    spaces и inline-комментарий. Конец блока — ближайшая строка с отступом 0 (секция
    верхнего уровня, напр. volumes:) или отступом 2 (соседний сервис)."""
    start = next((i for i, l in enumerate(lines)
                  if re.match(r'^  auth:\s*(#.*)?$', l)), None)
    if start is None:
        return None
    end = next((i for i in range(start + 1, len(lines)) if re.match(r'^(\S|  \S)', lines[i])),
               len(lines))
    return start, end


def _auth_children(lines, start, end):
    """Структура НЕПОСРЕДСТВЕННЫХ дочерних ключей auth (отступ == child_indent).
    Вложенные ключи чужих блоков (x-config:, command: и т.п.) не принимаются за
    environment/env_file. Многострочные скаляры (command: |, |2, >- …) пропускаются.
    Возвращает dict: child_indent, env (idx, indent, inline_dict) или None,
    env_file, env_entries [(idx, line)] — содержательные строки environment
    (без комментариев), нужные resolve_name и rollback."""
    info = {'child_indent': None, 'env': None, 'env_file': False, 'env_entries': []}
    scalar_indent, current_key = None, None
    for i in range(start + 1, end):
        line = lines[i]
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        indent = len(line) - len(line.lstrip(' '))
        if scalar_indent is not None:
            if indent > scalar_indent:
                continue  # внутри многострочного значения
            scalar_indent = None
        if info['child_indent'] is None:
            info['child_indent'] = indent
        if indent == info['child_indent']:
            if re.search(r':\s*[|>][+-]?\d*\s*(#.*)?$', line):
                scalar_indent = indent
                current_key = None
                continue
            current_key = line.strip().split(':', 1)[0].strip('"\'')
            if current_key == 'env_file':
                info['env_file'] = True
            elif current_key == 'environment':
                info['env'] = (i, indent, bool(re.search(r':\s*\{', line)))
            continue
        # Глубже child_indent: содержимое текущего ключа — берём только environment.
        if current_key == 'environment' and info['env'] is not None and not info['env'][2]:
            info['env_entries'].append((i, line))
    return info


def resolve_name(texts):
    """Имя ключа в .env: маппинг GOTRUE_<KEY> ищется ТОЛЬКО среди записей
    environment auth-сервиса (записи других ключей, других сервисов и тела
    многострочных скаляров не считаются), с отрезанными комментариями — и строками
    целиком, и inline (`... # ...`). При env_file у auth — имя GOTRUE_<KEY>."""
    entry_lines, env_file = [], False
    for text in texts:
        lines = text.splitlines()
        bounds = _auth_bounds(lines)
        if bounds is None:
            continue
        info = _auth_children(lines, bounds[0], bounds[1])
        env_file = env_file or info['env_file']
        entry_lines.extend(line for _, line in info['env_entries'])
    block_clean = '\n'.join(re.sub(r'\s+#.*$', '', line) for line in entry_lines)
    match = re.search(
        r'GOTRUE_' + KEY + r'\s*[:=]\s*\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-[^}]*)?\}', block_clean)
    if match:
        return match.group(1)
    return 'GOTRUE_' + KEY if env_file else None


def add_mapping_to_compose_text(text):
    """Чистая функция: добавить маппинг в environment auth-сервиса compose-текста.

    Возвращает (new_text, added_line, created_environment); (text, None, False) если
    активный маппинг уже есть; None если блок auth не найден или environment задан
    inline-словарём (не поддерживаем — ensure завершится инструкцией). Закомментированный
    маппинг НЕ считается существующим (resolve_name его игнорирует) — строка добавляется,
    комментарий не трогается. Другие сервисы и их комментарии не изменяются. Поддержаны
    оба стиля environment: map (KEY: value) и list (- KEY=value), в т.ч. блока,
    которого ещё нет. Переводы строк исходника (LF/CRLF, завершающий) сохраняются."""
    if resolve_name([text]):
        return text, None, False
    lines, newline, trailing = _split_lines(text)
    bounds = _auth_bounds(lines)
    if bounds is None:
        return None
    start, end = bounds
    info = _auth_children(lines, start, end)
    env = info['env']
    if env is not None and env[2]:
        return None  # environment inline-словарём — не поддерживаем
    if env is None:
        # environment у auth ещё нет — создаём блок из двух строк после `  auth:`.
        created_environment = True
        added = f'      {MAPPING_LINE}'
        lines[start + 1:start + 1] = ['    environment:', added]
    else:
        created_environment = False
        env_idx, env_indent, _ = env
        entries = info['env_entries']
        if entries and re.match(r'^\s*-\s', entries[0][1]):
            entry_indent = re.match(r'^(\s*)-\s', entries[0][1]).group(1)
            added = f'{entry_indent}- GOTRUE_{KEY}=${{{MAPPING_ENV_NAME}}}'
            lines.insert(entries[0][0], added)
        elif entries:
            # Отступ новой строки — как у существующих переменных.
            entry_indent = re.match(r'^(\s*)\S', entries[0][1]).group(1)
            added = f'{entry_indent}{MAPPING_LINE}'
            lines.insert(env_idx + 1, added)
        else:
            # environment пуст (только комментарии) — отступ от ключа environment,
            # а не от следующего соседнего (иначе строка уедет на уровень ports:).
            added = f'{" " * (env_indent + 2)}{MAPPING_LINE}'
            lines.insert(env_idx + 1, added)
    return newline.join(lines) + trailing, added, created_environment


def remove_mapping_from_compose_text(text, added_line, created_environment=False):
    """Чистая функция для rollback: удалить added_line среди записей environment
    auth (ровно одно вхождение; строка внутри многострочного скаляра или другого
    ключа не трогается). Если created_environment и environment после удаления пуст —
    удаляет и его заголовок. Возвращает (new_text, removed)."""
    lines, newline, trailing = _split_lines(text)
    bounds = _auth_bounds(lines)
    if bounds is None:
        return text, False
    info = _auth_children(lines, bounds[0], bounds[1])
    removed = False
    if info['env'] is not None:
        for idx, line in info['env_entries']:
            if line == added_line:
                del lines[idx]
                removed = True
                break
    if removed and created_environment:
        new_bounds = _auth_bounds(lines)
        info2 = _auth_children(lines, new_bounds[0], new_bounds[1])
        if info2['env'] is not None and not info2['env_entries']:
            del lines[info2['env'][0]]
    return newline.join(lines) + trailing, removed


def ensure_compose_mapping(backup_dir):
    """Если resolve_name не нашёл маппинг — добавить его в environment auth-сервиса
    (идемпотентно), провалидировать `docker compose config -q`, при ошибке вернуть
    прежний compose из бэкапа. Факт добавления фиксируется в бэкапе
    (mailer-hosts-compose-added.txt: имя файла, строка, создали ли environment)
    для хирургического rollback. Возвращает True, если compose был изменён."""
    if resolve_name(compose_texts()):
        return False
    for name in COMPOSE_FILES:
        path = SUPABASE_DIR / name
        if not path.exists():
            continue
        result = add_mapping_to_compose_text(_read_raw(path))
        if result is None:
            continue  # auth-блока в этом файле нет (или environment inline-словарь) — следующий
        new_text, added_line, created_environment = result
        if added_line is None:
            return False  # маппинг уже есть — гонка/правка между проверкой и правкой
        _write_raw(path, new_text)
        check = subprocess.run(COMPOSE + ['config', '-q'], cwd=SUPABASE_DIR,
                               capture_output=True, text=True)
        if check.returncode != 0:
            shutil.copy2(backup_dir / name, path)
            fail(f'docker compose config -q не прошёл после правки {name} '
                 f'({check.stderr.strip()[:300]}) — compose возвращён из бэкапа')
        (backup_dir / 'mailer-hosts-compose-added.txt').write_text(
            f'{name}\n{added_line}\n{"1" if created_environment else "0"}\n')
        print(f'== compose {name}: добавлена строка `{added_line}`'
              + (' (environment создан)' if created_environment else ''))
        return True
    fail('auth-сервис не найден или environment задан inline-словарём — добавьте '
         f'маппинг вручную: в environment auth: {MAPPING_LINE}')


def read_env_pairs():
    pairs = []
    for line in ENV_FILE.read_text().splitlines():
        key, sep, value = line.partition('=')
        if sep and not key.lstrip().startswith('#'):
            pairs.append((key.strip(), value.strip().strip('"').strip("'")))
    return pairs


def container_id():
    result = subprocess.run(COMPOSE + ['ps', '-q', 'auth'], cwd=SUPABASE_DIR,
                            capture_output=True, text=True)
    cid = result.stdout.strip()
    if result.returncode != 0 or not cid:
        fail(f'не удалось получить id контейнера auth: {result.stderr.strip()}')
    return cid


def do_backup():
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    dest = BACKUP_ROOT / f'auth-mailer-hosts-{stamp}'
    suffix = 2
    while dest.exists():
        dest = BACKUP_ROOT / f'auth-mailer-hosts-{stamp}-{suffix}'
        suffix += 1
    dest.mkdir(mode=0o700, parents=True)
    shutil.copy2(ENV_FILE, dest / 'supabase.env')
    for name in COMPOSE_FILES:
        src = SUPABASE_DIR / name
        if src.exists():
            shutil.copy2(src, dest / name)
    print(f'BACKUP={dest}')
    return dest


def audit_snapshot():
    """Полные значения почтовых ключей .env — для сверки в памяти. В печать
    не попадают: секретные выводятся только как «изменён» (fmt_audit)."""
    return {k: v for k, v in read_env_pairs() if AUDIT.search(k)}


def fmt_audit(key, value):
    """Представление значения для печати: секретные — без значения."""
    if SECRET_NAME.search(key):
        return '<изменён, значение не печатается>' if value else '<удалён>'
    return repr(value) if value else '<удалён/пуст>'


def cmd_inspect():
    texts = compose_texts()
    name = resolve_name(texts)
    pairs = read_env_pairs()
    current = {k: v for k, v in pairs if k == name or k == 'GOTRUE_' + KEY} if name else {}
    print('== compose: маппинг GOTRUE_MAILER_EXTERNAL_HOSTS -> .env')
    if name:
        mapping = name
    else:
        mapping = ('NOT MAPPED (и env_file нет) — apply сам добавит строку `'
                   + MAPPING_LINE + '` в environment auth-сервиса и запишет ключ в .env')
    print(f'  GOTRUE_{KEY} -> {mapping}')
    print('== .env: текущее значение')
    if current:
        for key, value in sorted(current.items()):
            print(f'  {key}={fmt_audit(key, value)}')
    else:
        print(f'  <ключа нет>')
    print('== env контейнера auth')
    result = subprocess.run(['docker', 'exec', container_id(), 'printenv', 'GOTRUE_' + KEY],
                            capture_output=True, text=True)
    value = result.stdout.strip()
    print(f'  GOTRUE_{KEY}={value if result.returncode == 0 else "<unset>"}'
          + ('' if result.returncode == 0 else ''))
    state = json.loads(subprocess.run(['docker', 'inspect', container_id()],
                                      capture_output=True, text=True).stdout)[0]['State']
    print(f'  status: {state["Status"]}')


def cmd_apply():
    backup = do_backup()
    before = audit_snapshot()

    texts = compose_texts()
    name = resolve_name(texts)
    if not name:
        # Маппинга нет (факт inspect на проде) — добавляем сами: одну строку в
        # environment auth-сервиса, с валидацией compose и откатом из бэкапа.
        print(f'== маппинг GOTRUE_{KEY} не найден — добавляю в compose auth-сервиса')
        ensure_compose_mapping(backup)
        name = resolve_name(compose_texts())
        if not name:
            fail('маппинг не добавился — см. выше')

    # Прежнее состояние управляемого ключа (ДО перезаписи) — для хирургического
    # rollback: откат вернёт ТОЛЬКО этот ключ и не заденет SMTP-правки после apply.
    managed_names = (name, 'GOTRUE_' + KEY, KEY)
    previous = [line for line in ENV_FILE.read_text().splitlines()
                if (lambda p: p[1] and p[0].strip() in managed_names)(line.partition('='))]
    (backup / 'mailer-hosts-previous.txt').write_text(
        '\n'.join(previous) + ('\n' if previous else ''))
    # Применённое имя ключа — rollback удалит именно его даже при нестандартном
    # маппинге и при пустом previous (ключа не было до apply).
    (backup / 'mailer-hosts-name.txt').write_text(name + '\n')
    print(f'== прежнее состояние ключа сохранено в бэкап: строк: {len(previous)}')

    # Дедупликация: убираем оба варианта имени, пишем один.
    kept = []
    for line in ENV_FILE.read_text().splitlines():
        key, sep, _ = line.partition('=')
        if sep and key.strip() in managed_names:
            continue
        kept.append(line)
    stamp = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    kept.append(f'# Разрешённые внешние хосты для ссылок мейлера gotrue (auth-mailer-hosts, {stamp})')
    kept.append(f'{name}={EXTERNAL_HOSTS}')
    _write_raw(ENV_FILE, '\n'.join(kept) + '\n')
    print(f'== .env обновлён: {name}={EXTERNAL_HOSTS}')

    after = audit_snapshot()
    changed = {k for k in set(before) | set(after) if before.get(k) != after.get(k)}
    # Изменение самого управляемого ключа — ожидаемо; всё остальное — регрессия.
    unexpected = {k for k in changed if k not in (name, 'GOTRUE_' + KEY, KEY)}
    print('== сверка почтовых ключей .env до/после (значения USER/PASS не печатаются):')
    print(f'  изменённых ключей: {len(changed)}, неожиданных: {len(unexpected)}')
    for key in sorted(unexpected):
        print(f'  DIFF: {key}: {fmt_audit(key, before.get(key))} -> {fmt_audit(key, after.get(key))}')
    if unexpected:
        fail('почтовые ключи .env изменились помимо управляемого — откат вручную из ' + str(backup))

    result = subprocess.run(COMPOSE + ['up', '-d', '--no-deps', 'auth'], cwd=SUPABASE_DIR,
                            capture_output=True, text=True)
    sys.stdout.write(result.stdout)
    sys.stderr.write(result.stderr)
    if result.returncode != 0:
        fail('docker compose up -d --no-deps auth завершился с ошибкой')

    time.sleep(3)
    cid = container_id()
    data = json.loads(subprocess.run(['docker', 'inspect', cid],
                                     capture_output=True, text=True).stdout)[0]
    if data['State']['Status'] != 'running':
        fail(f'контейнер auth не running: {data["State"]["Status"]}')
    env = dict(line.partition('=')[::2] for line in data['Config']['Env'])
    got = env.get('GOTRUE_' + KEY, '')
    print(f'== env контейнера auth: GOTRUE_{KEY}={got!r}: '
          + ('OK' if got == EXTERNAL_HOSTS else f'MISMATCH (ожидалось {EXTERNAL_HOSTS!r})'))
    if got != EXTERNAL_HOSTS:
        fail('env контейнера не совпал с ожиданием — см. выше')
    print('APPLY OK')


def cmd_rollback(backup_name):
    if backup_name:
        if not re.fullmatch(r'auth-mailer-hosts-[0-9T]+Z(-[0-9]+)?', backup_name):
            fail('backup_name: ожидается auth-mailer-hosts-<UTC-метка>')
        backup_dir = BACKUP_ROOT / backup_name
    else:
        # Строгий шаблон имени: страховочные каталоги auth-mailer-hosts-pre-rollback-*
        # (в них нет mailer-hosts-previous.txt) не должны попадать в выбор.
        backups = [p.parent for p in BACKUP_ROOT.glob('auth-mailer-hosts-*/supabase.env')
                   if re.fullmatch(r'auth-mailer-hosts-[0-9]{8}T[0-9]{6}Z(-[0-9]+)?', p.parent.name)]
        if not backups:
            fail('бэкапы auth-mailer-hosts-* не найдены')
        backups.sort(key=lambda p: (p.stat().st_mtime, p.name))
        backup_dir = backups[-1]  # самый поздний завершённого вида
    previous_file = backup_dir / 'mailer-hosts-previous.txt'
    if not previous_file.exists():
        fail(f'{previous_file} не найден — хирургический откат невозможен; '
             f'верните .env вручную из {backup_dir}/supabase.env')
    previous = previous_file.read_text().splitlines()
    print(f'== хирургический rollback из {backup_dir}: '
          f'возвращаю только управляемый ключ ({len(previous)} строк), SMTP не трогаю')

    # Имя, под которым ключ был записан при apply: из бэкапа, иначе — текущий маппинг.
    name_file = backup_dir / 'mailer-hosts-name.txt'
    applied_name = name_file.read_text().strip() if name_file.exists() else resolve_name(compose_texts())
    print(f'== имя управляемого ключа при apply: {applied_name or "<не определено>"}')

    # Страховка: текущий .env сохраняем до любых правок.
    safety = BACKUP_ROOT / ('auth-mailer-hosts-pre-rollback-'
                            + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ'))
    safety.mkdir(mode=0o700, parents=True)
    shutil.copy2(ENV_FILE, safety / 'supabase.env')
    print(f'== текущий .env сохранён в {safety}')

    # Сначала compose (с валидацией), потом .env: при падении config -q .env ещё
    # не тронут и состояние остаётся консистентным (codex r2 finding 6).
    added_file = backup_dir / 'mailer-hosts-compose-added.txt'
    if added_file.exists():
        added_info = added_file.read_text().splitlines()
        if len(added_info) >= 2:
            compose_name, added_line = added_info[0], added_info[1]
            created_environment = len(added_info) >= 3 and added_info[2].strip() == '1'
            compose_path = SUPABASE_DIR / compose_name
            # Страховка текущего compose — восстанавливаем из НЕЁ (а не из бэкапа
            # apply), чтобы не потерять правки, сделанные после apply.
            shutil.copy2(compose_path, safety / compose_name)
            new_text, removed = remove_mapping_from_compose_text(
                _read_raw(compose_path), added_line, created_environment)
            if removed:
                _write_raw(compose_path, new_text)
                check = subprocess.run(COMPOSE + ['config', '-q'], cwd=SUPABASE_DIR,
                                       capture_output=True, text=True)
                if check.returncode != 0:
                    shutil.copy2(safety / compose_name, compose_path)
                    fail(f'docker compose config -q не прошёл после отката маппинга '
                         f'({check.stderr.strip()[:300]}) — compose возвращён из страховочной копии')
                print(f'== compose {compose_name}: удалена добавленная apply строка `{added_line}`'
                      + (' и пустой заголовок environment' if created_environment else ''))
            else:
                print(f'== compose {compose_name}: строка `{added_line}` уже отсутствует')

    managed = {'GOTRUE_' + KEY, KEY}
    if applied_name:
        managed.add(applied_name)
    for line in previous:
        key, sep, _ = line.partition('=')
        if sep and key.strip():
            managed.add(key.strip())
    kept = []
    for line in ENV_FILE.read_text().splitlines():
        key, sep, _ = line.partition('=')
        if sep and key.strip() in managed:
            continue
        kept.append(line)
    kept.extend(previous)
    _write_raw(ENV_FILE, '\n'.join(kept) + '\n')
    print(f'== .env обновлён: управляемый ключ возвращён к прежнему состоянию '
          f'({"<удалён>" if not previous else "восстановлен"})')

    result = subprocess.run(COMPOSE + ['up', '-d', '--no-deps', 'auth'], cwd=SUPABASE_DIR,
                            capture_output=True, text=True)
    sys.stdout.write(result.stdout)
    sys.stderr.write(result.stderr)
    if result.returncode != 0:
        fail('docker compose up -d --no-deps auth завершился с ошибкой')
    time.sleep(3)
    data = json.loads(subprocess.run(['docker', 'inspect', container_id()],
                                     capture_output=True, text=True).stdout)[0]
    if data['State']['Status'] != 'running':
        fail(f'контейнер auth не running: {data["State"]["Status"]}')
    env = dict(line.partition('=')[::2] for line in data['Config']['Env'])
    print(f'== env контейнера после rollback: GOTRUE_{KEY}={env.get("GOTRUE_" + KEY, "<unset>")!r}')
    print('ROLLBACK OK')


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ('inspect', 'apply', 'rollback'):
        fail('usage: auth-mailer-hosts.py inspect|apply|rollback [backup_name]')
    os.umask(0o077)
    mode = sys.argv[1]
    if mode == 'inspect':
        cmd_inspect()
    elif mode == 'apply':
        cmd_apply()
    else:
        cmd_rollback(sys.argv[2] if len(sys.argv) > 2 else '')


if __name__ == '__main__':
    main()
