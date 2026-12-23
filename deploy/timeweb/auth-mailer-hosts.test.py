#!/usr/bin/env python3
"""Тесты add/remove_mapping_to_compose_text (auth-mailer-hosts.py) на синтетических compose-текстах.

Запуск из корня репозитория:
    python deploy/timeweb/auth-mailer-hosts.test.py
"""
import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    'auth_mailer_hosts', Path(__file__).with_name('auth-mailer-hosts.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

COMPOSE_WITH_ENV = """\
version: "3.8"
services:
  db:
    image: postgres
  auth:
    image: supabase/gotrue
    environment:
      GOTRUE_SMTP_HOST: ${SMTP_HOST}
      GOTRUE_SITE_URL: ${SITE_URL}
  rest:
    environment:
      GOTRUE_MAILER_EXTERNAL_HOSTS: ${OTHER}
"""

COMPOSE_WITHOUT_ENV = """\
version: "3.8"
services:
  auth:
    image: supabase/gotrue
    ports:
      - "9999:9999"
"""

COMPOSE_ALREADY_MAPPED = """\
services:
  auth:
    environment:
      GOTRUE_MAILER_EXTERNAL_HOSTS: ${MAILER_EXTERNAL_HOSTS}
      GOTRUE_SMTP_HOST: ${SMTP_HOST}
"""

COMPOSE_COMMENTED_MAPPING = """\
services:
  auth:
    environment:
      # GOTRUE_MAILER_EXTERNAL_HOSTS: ${OLD_HOSTS}
      GOTRUE_SMTP_HOST: ${SMTP_HOST}
"""

COMPOSE_LIST_STYLE = """\
services:
  auth:
    environment:
      - GOTRUE_SMTP_HOST=${SMTP_HOST}
      - GOTRUE_SITE_URL=${SITE_URL}
"""

# Идентичная строка маппинга у сервиса ДО auth — regression к удалению чужой строки.
COMPOSE_SAME_LINE_BEFORE_AUTH = """\
services:
  rest:
    environment:
      GOTRUE_MAILER_EXTERNAL_HOSTS: ${MAILER_EXTERNAL_HOSTS}
  auth:
    environment:
      GOTRUE_SMTP_HOST: ${SMTP_HOST}
"""

COMPOSE_INLINE_HEADER_COMMENTS = """\
services:
  auth: # gotrue
    image: supabase/gotrue
    environment: # env
      GOTRUE_SMTP_HOST: ${SMTP_HOST}
"""

COMPOSE_MULTILINE_SCALAR = """\
services:
  auth:
    command: |
      echo environment:
      echo GOTRUE_MAILER_EXTERNAL_HOSTS: ${DECOY}
    environment:
      GOTRUE_SMTP_HOST: ${SMTP_HOST}
"""

COMPOSE_INLINE_DICT_ENV = """\
services:
  auth:
    environment: {GOTRUE_SMTP_HOST: ${SMTP_HOST}}
"""

# Вложенный environment внутри другого ключа auth (x-config) — не блок auth.
COMPOSE_NESTED_X_CONFIG = """\
services:
  auth:
    x-config:
      environment:
        GOTRUE_MAILER_EXTERNAL_HOSTS: ${DECOY}
    environment:
      GOTRUE_SMTP_HOST: ${SMTP_HOST}
"""

# Явный индикатор отступа многострочного скаляра (|2).
COMPOSE_MULTILINE_EXPLICIT_INDENT = """\
services:
  auth:
    command: |2
        echo GOTRUE_MAILER_EXTERNAL_HOSTS: ${DECOY}
    environment:
      GOTRUE_SMTP_HOST: ${SMTP_HOST}
"""

# Пустой environment (только комментарий), за ним соседний ключ — regression
# к отступу новой строки от соседа (codex r2 finding 4).
COMPOSE_EMPTY_ENV_WITH_COMMENT = """\
services:
  auth:
    environment:
      # скоро добавим
    ports:
      - "9999:9999"
"""

# Заголовок auth с trailing spaces; секция верхнего уровня после сервисов.
COMPOSE_TRAILING_SPACES_TOP_LEVEL = "services:\n  auth:   \n    image: x\nvolumes:\n  data: {}\n"

# Идентичная строка маппинга внутри многострочного скаляра command: | (rollback
# не должен удалять её вместо строки environment — codex r2 finding 5).
COMPOSE_SCALAR_WITH_SAME_LINE = """\
services:
  auth:
    command: |
      echo GOTRUE_MAILER_EXTERNAL_HOSTS: ${MAILER_EXTERNAL_HOSTS}
    environment:
      GOTRUE_SMTP_HOST: ${SMTP_HOST}
"""

EXPECTED_LINE = 'GOTRUE_MAILER_EXTERNAL_HOSTS: ${MAILER_EXTERNAL_HOSTS}'
EXPECTED_LINE_INDENTED = f'      {EXPECTED_LINE}'


class TestAddMapping(unittest.TestCase):
    def test_with_environment_map_style(self):
        new_text, added, created = m.add_mapping_to_compose_text(COMPOSE_WITH_ENV)
        self.assertFalse(created)
        self.assertEqual(added, EXPECTED_LINE_INDENTED)
        lines = new_text.splitlines()
        idx = lines.index(EXPECTED_LINE_INDENTED)
        # Строка внутри environment auth, сразу после environment:
        self.assertEqual(lines[idx - 1], '    environment:')
        # Соседние строки не тронуты, другие сервисы целы:
        self.assertIn('      GOTRUE_SMTP_HOST: ${SMTP_HOST}', lines)
        self.assertIn('      GOTRUE_SITE_URL: ${SITE_URL}', lines)
        self.assertIn('      GOTRUE_MAILER_EXTERNAL_HOSTS: ${OTHER}', lines)
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')

    def test_without_environment(self):
        new_text, added, created = m.add_mapping_to_compose_text(COMPOSE_WITHOUT_ENV)
        self.assertTrue(created)
        self.assertEqual(added, EXPECTED_LINE_INDENTED)
        lines = new_text.splitlines()
        auth_idx = lines.index('  auth:')
        self.assertEqual(lines[auth_idx + 1], '    environment:')
        self.assertEqual(lines[auth_idx + 2], EXPECTED_LINE_INDENTED)
        # ports auth не тронуты
        self.assertIn('    ports:', lines)
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')

    def test_already_mapped_is_idempotent(self):
        new_text, added, created = m.add_mapping_to_compose_text(COMPOSE_ALREADY_MAPPED)
        self.assertIsNone(added)
        self.assertFalse(created)
        self.assertEqual(new_text, COMPOSE_ALREADY_MAPPED)

    def test_commented_mapping_not_counted(self):
        new_text, added, created = m.add_mapping_to_compose_text(COMPOSE_COMMENTED_MAPPING)
        self.assertIsNotNone(added)
        # Комментарий сохранён, активная строка добавлена
        self.assertIn('      # GOTRUE_MAILER_EXTERNAL_HOSTS: ${OLD_HOSTS}', new_text.splitlines())
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')

    def test_list_style_environment(self):
        new_text, added, _ = m.add_mapping_to_compose_text(COMPOSE_LIST_STYLE)
        self.assertEqual(added, '      - GOTRUE_MAILER_EXTERNAL_HOSTS=${MAILER_EXTERNAL_HOSTS}')
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')

    def test_no_auth_block_returns_none(self):
        self.assertIsNone(m.add_mapping_to_compose_text('services:\n  db:\n    image: x\n'))

    def test_does_not_touch_other_services_mapping(self):
        # Маппинг только у сервиса rest, у auth его нет — добавляем в auth
        new_text, added, _ = m.add_mapping_to_compose_text(COMPOSE_WITH_ENV)
        self.assertIsNotNone(added)
        rest_idx = new_text.splitlines().index('  rest:')
        self.assertIn('      GOTRUE_MAILER_EXTERNAL_HOSTS: ${OTHER}',
                      new_text.splitlines()[rest_idx:])

    def test_inline_header_comments_recognized(self):
        new_text, added, _ = m.add_mapping_to_compose_text(COMPOSE_INLINE_HEADER_COMMENTS)
        self.assertIsNotNone(added)
        # Ровно ОДИН заголовок environment (не создали дубль — codex r2 finding 8):
        self.assertEqual(sum(1 for l in new_text.splitlines()
                             if l.strip().startswith('environment:')), 1)
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')

    def test_nested_x_config_environment_ignored(self):
        # environment внутри x-config — не блок auth: маппинг добавляется в
        # настоящий environment, resolve_name не берёт DECOY (codex r2 finding 2).
        self.assertIsNone(m.resolve_name([COMPOSE_NESTED_X_CONFIG]))
        new_text, added, _ = m.add_mapping_to_compose_text(COMPOSE_NESTED_X_CONFIG)
        self.assertIsNotNone(added)
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')

    def test_multiline_scalar_explicit_indent_indicator(self):
        # |2 — явный индикатор отступа: строка маппинга внутри скаляра не считается
        # маппингом (codex r2 finding 3).
        self.assertIsNone(m.resolve_name([COMPOSE_MULTILINE_EXPLICIT_INDENT]))
        new_text, added, _ = m.add_mapping_to_compose_text(COMPOSE_MULTILINE_EXPLICIT_INDENT)
        self.assertIsNotNone(added)
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')

    def test_empty_env_with_comment_inserts_at_env_indent(self):
        # environment пуст (только комментарий) — новая строка на отступе
        # environment+2, а не на уровне соседнего ports: (codex r2 finding 4).
        new_text, added, _ = m.add_mapping_to_compose_text(COMPOSE_EMPTY_ENV_WITH_COMMENT)
        self.assertEqual(added, EXPECTED_LINE_INDENTED)
        lines = new_text.splitlines()
        idx = lines.index(EXPECTED_LINE_INDENTED)
        # Строка сразу после заголовка environment (отступ environment+2, не уровень ports:)
        self.assertEqual(lines[idx - 1], '    environment:')
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')

    def test_trailing_spaces_and_top_level_section(self):
        # `  auth:   ` с trailing spaces находится; секция верхнего уровня (volumes:)
        # после services закрывает блок auth (codex r2 finding 1).
        new_text, added, _ = m.add_mapping_to_compose_text(COMPOSE_TRAILING_SPACES_TOP_LEVEL)
        self.assertIsNotNone(added)
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')
        self.assertIn('volumes:', new_text)

    def test_multiline_scalar_not_taken_for_environment(self):
        # Строка `environment:` внутри command: | — не блок; маппинг добавляется в
        # настоящий environment ниже.
        new_text, added, _ = m.add_mapping_to_compose_text(COMPOSE_MULTILINE_SCALAR)
        self.assertIsNotNone(added)
        lines = new_text.splitlines()
        idx = lines.index(EXPECTED_LINE_INDENTED)
        self.assertEqual(lines[idx - 1], '    environment:')
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')

    def test_inline_dict_environment_not_supported(self):
        self.assertIsNone(m.add_mapping_to_compose_text(COMPOSE_INLINE_DICT_ENV))

    def test_crlf_preserved(self):
        crlf_text = COMPOSE_WITH_ENV.replace('\n', '\r\n')
        new_text, added, _ = m.add_mapping_to_compose_text(crlf_text)
        self.assertIsNotNone(added)
        self.assertIn('\r\n', new_text)
        self.assertNotIn('\n', new_text.replace('\r\n', ''))


class TestRemoveMapping(unittest.TestCase):
    def test_removes_only_auth_occurrence(self):
        # apply добавил строку в auth; такая же строка есть у rest ДО auth —
        # rollback удаляет ТОЛЬКО строку внутри auth (codex r1 finding 2).
        after_apply, added, _ = m.add_mapping_to_compose_text(COMPOSE_SAME_LINE_BEFORE_AUTH)
        self.assertIsNotNone(added)
        self.assertEqual(after_apply.count(EXPECTED_LINE_INDENTED), 2)
        restored, removed = m.remove_mapping_from_compose_text(after_apply, EXPECTED_LINE_INDENTED)
        self.assertTrue(removed)
        self.assertEqual(restored.count(EXPECTED_LINE_INDENTED), 1)
        # Осталась строка rest, удалена строка auth:
        lines = restored.splitlines()
        rest_idx = lines.index('  rest:')
        auth_idx = lines.index('  auth:')
        self.assertIn(EXPECTED_LINE_INDENTED, lines[rest_idx:auth_idx])
        self.assertNotIn(EXPECTED_LINE_INDENTED, lines[auth_idx:])

    def test_created_environment_header_removed_when_empty(self):
        after_apply, added, created = m.add_mapping_to_compose_text(COMPOSE_WITHOUT_ENV)
        self.assertTrue(created)
        restored, removed = m.remove_mapping_from_compose_text(after_apply, added, created)
        self.assertTrue(removed)
        # Заголовок environment (созданный apply) удалён вместе со строкой:
        self.assertNotIn('    environment:', restored.splitlines())
        self.assertEqual(restored, COMPOSE_WITHOUT_ENV)

    def test_existing_environment_header_kept(self):
        after_apply, added, created = m.add_mapping_to_compose_text(COMPOSE_WITH_ENV)
        self.assertFalse(created)
        restored, removed = m.remove_mapping_from_compose_text(after_apply, added, created)
        self.assertTrue(removed)
        self.assertIn('    environment:', restored.splitlines())
        self.assertIn('      GOTRUE_SMTP_HOST: ${SMTP_HOST}', restored.splitlines())

    def test_remove_absent_line_is_noop(self):
        restored, removed = m.remove_mapping_from_compose_text(COMPOSE_WITH_ENV, EXPECTED_LINE_INDENTED)
        self.assertFalse(removed)
        self.assertEqual(restored, COMPOSE_WITH_ENV)

    def test_remove_ignores_same_line_inside_scalar(self):
        # Строка маппинга внутри command: | не трогается; удаляется только запись
        # environment (codex r2 finding 5).
        after_apply, added, _ = m.add_mapping_to_compose_text(COMPOSE_SCALAR_WITH_SAME_LINE)
        self.assertIsNotNone(added)
        # В environment появилась ровно одна добавленная строка:
        self.assertEqual(after_apply.splitlines().count(added), 1)
        restored, removed = m.remove_mapping_from_compose_text(after_apply, added)
        self.assertTrue(removed)
        # Строка в command осталась, добавленная запись environment удалена:
        self.assertIn('      echo ' + EXPECTED_LINE, restored.splitlines())
        self.assertNotIn(added, restored.splitlines())
        self.assertIn('    environment:', restored.splitlines())


if __name__ == '__main__':
    unittest.main(verbosity=2)
