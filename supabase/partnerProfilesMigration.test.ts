import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Офлайн-семантика миграции 0053_partner_profiles.sql: структура таблицы,
// форматные CHECK'и реквизитов, уникальный индекс на пару (kind, ref),
// constraint-trigger ссылочной целостности, guard-триггер is_own,
// границы RLS (владелец своё / admin всё / delete никому / гостю и баристе
// ни одной политики), сид is_own для XO. Поведение под нагрузкой (RLS под
// ролями, upsert) покрыто интеграционным прогоном supabase/tests/partnerProfiles
// (workflow migration-test) — здесь то, что можно проверить без Postgres.

const FILE = path.resolve(__dirname, 'migrations', '0053_partner_profiles.sql');
const sql = () => fs.readFileSync(FILE, 'utf8').replace(/--.*$/gm, '').replace(/\s+/g, ' ').toLowerCase();

describe('0053_partner_profiles', () => {
  it('exists', () => {
    expect(fs.existsSync(FILE)).toBe(true);
  });

  it('creates the table with the owner’s shape: kinds, requisites, contacts, is_own', () => {
    const text = sql();
    expect(text).toMatch(/create table if not exists public\.partner_profiles \(/);
    expect(text).toMatch(/partner_kind text not null check \(partner_kind in \('cafe', 'roastery'\)\)/);
    expect(text).toMatch(/partner_ref text not null/);
    expect(text).toMatch(/legal_form text check \(legal_form is null or legal_form in \('ip', 'ooo'\)\)/);
    expect(text).toMatch(/inn text check \(inn is null or inn ~ '\^\[0-9\]\{10\}\(\[0-9\]\{2\}\)\?\$'\)/);
    expect(text).toMatch(/ogrn text check \(ogrn is null or ogrn ~ '\^\[0-9\]\{13\}\(\[0-9\]\{2\}\)\?\$'\)/);
    expect(text).toMatch(/bank_account text check \(bank_account is null or bank_account ~ '\^\[0-9\]\{20\}\$'\)/);
    expect(text).toMatch(/bik text check \(bik is null or bik ~ '\^\[0-9\]\{9\}\$'\)/);
    expect(text).toMatch(/corr_account text check \(corr_account is null or corr_account ~ '\^\[0-9\]\{20\}\$'\)/);
    expect(text).toMatch(/is_own boolean not null default false/);
    expect(text).toMatch(/updated_at timestamptz not null default now\(\)/);
  });

  it('enforces one card per partner via a unique index on (partner_kind, partner_ref)', () => {
    const text = sql();
    expect(text).toMatch(
      /create unique index if not exists partner_profiles_partner_uidx on public\.partner_profiles \(partner_kind, partner_ref\)/
    );
  });

  it('validates partner existence in the directory via a constraint trigger', () => {
    const text = sql();
    expect(text).toMatch(/create or replace function public\.partner_profiles_assert_partner_exists\(\)/);
    expect(text).toMatch(
      /create constraint trigger partner_profiles_partner_exists after insert or update of partner_kind, partner_ref/
    );
    // Две ветки: cafe -> coffee_shops.slug, roastery -> roasters.slug.
    expect(text).toMatch(/from public\.coffee_shops s where s\.slug = new\.partner_ref/);
    expect(text).toMatch(/from public\.roasters r where r\.slug = new\.partner_ref/);
  });

  it('lets only admin flip the is_own flag (guard trigger)', () => {
    const text = sql();
    expect(text).toMatch(/create or replace function public\.partner_profiles_guard_is_own\(\)/);
    expect(text).toMatch(/create trigger partner_profiles_guard_is_own before insert or update/);
    expect(text).toMatch(/p\.role = 'admin'/);
  });

  it('keeps RLS tight: partner own card, admin all, no deletes, nothing for guests/baristas', () => {
    const text = sql();
    expect(text).toMatch(/alter table public\.partner_profiles enable row level security/);
    expect(text).toMatch(/revoke delete on public\.partner_profiles from anon, authenticated/);
    expect(text).toMatch(/grant select, insert, update on public\.partner_profiles to authenticated/);
    // Владелец: своя карточка (read/create/update) — только cafe_admin/roaster_admin со своей привязкой.
    expect(text).toMatch(/create policy "partner staff read own partner profile"[^;]*for select/);
    expect(text).toMatch(/create policy "partner staff insert own partner profile"[^;]*for insert/);
    expect(text).toMatch(/create policy "partner staff update own partner profile"[^;]*for update[^;]*with check/);
    expect(text).toMatch(/p\.role = 'cafe_admin' and p\.cafe_id = partner_profiles\.partner_ref/);
    expect(text).toMatch(/p\.role = 'roaster_admin' and p\.roaster_id = partner_profiles\.partner_ref/);
    // Админ: все карточки.
    expect(text).toMatch(/create policy "admin manage all partner profiles"[^;]*for all/);
    // Удаления нет ни у кого.
    expect(text).not.toMatch(/create policy[^;]*for delete/);
  });

  it('seeds XO COFFEE Всеволожск as an own point (idempotent)', () => {
    const text = sql();
    expect(text).toMatch(/insert into public\.partner_profiles \(partner_kind, partner_ref, is_own\)/);
    expect(text).toMatch(/'cafe', 'shop-xo-vsevolozhsk', true/);
    expect(text).toMatch(/on conflict \(partner_kind, partner_ref\) do update set is_own = true/);
  });
});
