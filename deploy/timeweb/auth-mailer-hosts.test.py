#!/usr/bin/env python3
"""Тесты add_mapping_to_compose_text (auth-mailer-hosts.py) на синтетических compose-текстах.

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

EXPECTED_LINE = 'GOTRUE_MAILER_EXTERNAL_HOSTS: ${MAILER_EXTERNAL_HOSTS}'


class TestAddMapping(unittest.TestCase):
    def test_with_environment_map_style(self):
        new_text, added = m.add_mapping_to_compose_text(COMPOSE_WITH_ENV)
        self.assertEqual(added, f'      {EXPECTED_LINE}')
        lines = new_text.splitlines()
        idx = lines.index(f'      {EXPECTED_LINE}')
        # Строка внутри environment auth, сразу после environment:
        self.assertEqual(lines[idx - 1], '    environment:')
        # Соседние строки не тронуты, другие сервисы целы:
        self.assertIn('      GOTRUE_SMTP_HOST: ${SMTP_HOST}', lines)
        self.assertIn('      GOTRUE_SITE_URL: ${SITE_URL}', lines)
        self.assertIn('      GOTRUE_MAILER_EXTERNAL_HOSTS: ${OTHER}', lines)
        # Итог валиден для resolve_name: маппинг находится, имя — MAILER_EXTERNAL_HOSTS
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')

    def test_without_environment(self):
        new_text, added = m.add_mapping_to_compose_text(COMPOSE_WITHOUT_ENV)
        self.assertEqual(added, f'      {EXPECTED_LINE}')
        lines = new_text.splitlines()
        auth_idx = lines.index('  auth:')
        self.assertEqual(lines[auth_idx + 1], '    environment:')
        self.assertEqual(lines[auth_idx + 2], f'      {EXPECTED_LINE}')
        # ports auth не тронуты
        self.assertIn('    ports:', lines)
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')

    def test_already_mapped_is_idempotent(self):
        new_text, added = m.add_mapping_to_compose_text(COMPOSE_ALREADY_MAPPED)
        self.assertIsNone(added)
        self.assertEqual(new_text, COMPOSE_ALREADY_MAPPED)

    def test_commented_mapping_not_counted(self):
        new_text, added = m.add_mapping_to_compose_text(COMPOSE_COMMENTED_MAPPING)
        self.assertIsNotNone(added)
        # Комментарий сохранён, активная строка добавлена
        self.assertIn('      # GOTRUE_MAILER_EXTERNAL_HOSTS: ${OLD_HOSTS}', new_text.splitlines())
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')

    def test_list_style_environment(self):
        new_text, added = m.add_mapping_to_compose_text(COMPOSE_LIST_STYLE)
        self.assertEqual(added, '      - GOTRUE_MAILER_EXTERNAL_HOSTS=${MAILER_EXTERNAL_HOSTS}')
        self.assertEqual(m.resolve_name([new_text]), 'MAILER_EXTERNAL_HOSTS')

    def test_no_auth_block_returns_none(self):
        self.assertIsNone(m.add_mapping_to_compose_text('services:\n  db:\n    image: x\n'))

    def test_does_not_touch_other_services_mapping(self):
        # Маппинг только у сервиса rest, у auth его нет — добавляем в auth
        new_text, added = m.add_mapping_to_compose_text(COMPOSE_WITH_ENV)
        self.assertIsNotNone(added)
        rest_idx = new_text.splitlines().index('  rest:')
        self.assertIn('      GOTRUE_MAILER_EXTERNAL_HOSTS: ${OTHER}',
                      new_text.splitlines()[rest_idx:])


if __name__ == '__main__':
    unittest.main(verbosity=2)
