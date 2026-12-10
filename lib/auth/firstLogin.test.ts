import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasSeenLoyaltyFirstVisit,
  isNewGuestAccount,
  markLoyaltyFirstVisitSeen,
  NEW_GUEST_WINDOW_MS,
  shouldOpenLoyaltyFirst,
} from './firstLogin';

describe('isNewGuestAccount', () => {
  const now = Date.parse('2026-12-10T12:00:00.000Z');

  it('аккаунт, созданный только что, — новый гость', () => {
    expect(isNewGuestAccount('2026-12-10T11:59:00.000Z', now)).toBe(true);
    expect(isNewGuestAccount(new Date(now).toISOString(), now)).toBe(true);
  });

  it('аккаунт старше 7 дней — уже не новый гость (повторные входы не меняются)', () => {
    expect(isNewGuestAccount(new Date(now - NEW_GUEST_WINDOW_MS - 1000).toISOString(), now)).toBe(false);
    expect(isNewGuestAccount('2026-01-01T00:00:00.000Z', now)).toBe(false);
  });

  it('пустая или битая дата — не новый гость', () => {
    expect(isNewGuestAccount(null, now)).toBe(false);
    expect(isNewGuestAccount(undefined, now)).toBe(false);
    expect(isNewGuestAccount('not-a-date', now)).toBe(false);
  });
});

describe('флаг первого показа лояльности (localStorage по userId)', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('до показа новый гость идёт на /loyalty, после показа — обычное поведение', () => {
    const createdAt = new Date().toISOString();
    expect(shouldOpenLoyaltyFirst('user-1', createdAt)).toBe(true);

    markLoyaltyFirstVisitSeen('user-1');
    expect(hasSeenLoyaltyFirstVisit('user-1')).toBe(true);
    expect(shouldOpenLoyaltyFirst('user-1', createdAt)).toBe(false);
  });

  it('флаг раздельный по userId на общем устройстве', () => {
    const createdAt = new Date().toISOString();
    markLoyaltyFirstVisitSeen('user-1');
    expect(shouldOpenLoyaltyFirst('user-2', createdAt)).toBe(true);
  });

  it('старый аккаунт без флага не перенаправляется', () => {
    expect(shouldOpenLoyaltyFirst('old-user', '2026-01-01T00:00:00.000Z')).toBe(false);
  });
});
