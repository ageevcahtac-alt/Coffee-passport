import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOYALTY_FLIP_SEEN_EVENT } from './loyaltyFlipSeenFlag';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

async function loadFlag() {
  return import('./loyaltyFlipSeenFlag');
}

describe('loyaltyFlipSeenFlag', () => {
  beforeEach(() => {
    vi.resetModules();
    (globalThis as unknown as { window: EventTarget & { localStorage: MemoryStorage } }).window =
      Object.assign(new EventTarget(), { localStorage: new MemoryStorage() });
  });

  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('по умолчанию переворот не видели, после отметки — видели навсегда', async () => {
    const { hasSeenLoyaltyFlip, markLoyaltyFlipSeen } = await loadFlag();
    expect(hasSeenLoyaltyFlip('user-1')).toBe(false);
    markLoyaltyFlipSeen('user-1');
    expect(hasSeenLoyaltyFlip('user-1')).toBe(true);
    expect(window.localStorage.getItem('coffee-passport:loyalty-flip-seen:user-1')).toBe('1');
  });

  it('разделяет флаг по userId: другой гость на том же устройстве увидит хинт', async () => {
    const { hasSeenLoyaltyFlip, markLoyaltyFlipSeen } = await loadFlag();
    markLoyaltyFlipSeen('user-1');
    expect(hasSeenLoyaltyFlip('user-2')).toBe(false);
  });

  it('без userId использует гостевой ключ устройства', async () => {
    const { hasSeenLoyaltyFlip, markLoyaltyFlipSeen } = await loadFlag();
    expect(hasSeenLoyaltyFlip(null)).toBe(false);
    markLoyaltyFlipSeen(null);
    expect(hasSeenLoyaltyFlip(null)).toBe(true);
    expect(hasSeenLoyaltyFlip(undefined)).toBe(true);
    expect(window.localStorage.getItem('coffee-passport:loyalty-flip-seen')).toBe('1');
  });

  it('без window (SSR) не бросает исключение и не пишет в память серверного процесса (Codex r2)', async () => {
    const { hasSeenLoyaltyFlip, markLoyaltyFlipSeen } = await loadFlag();
    delete (globalThis as { window?: unknown }).window;
    expect(hasSeenLoyaltyFlip('user-1')).toBe(false);
    expect(() => markLoyaltyFlipSeen('user-1')).not.toThrow();
    expect(hasSeenLoyaltyFlip('user-1')).toBe(false);
  });

  it('при заблокированном localStorage скрывает хинт и на других картах в пределах вкладки (Codex r1)', async () => {
    const { hasSeenLoyaltyFlip, markLoyaltyFlipSeen } = await loadFlag();
    const otherCardListener = vi.fn(() => hasSeenLoyaltyFlip('user-1'));
    window.addEventListener(LOYALTY_FLIP_SEEN_EVENT, otherCardListener);
    (globalThis as unknown as { window: { localStorage: unknown } }).window.localStorage = {
      getItem() { throw new Error('denied'); },
      setItem() { throw new Error('quota'); },
    };

    expect(hasSeenLoyaltyFlip('user-1')).toBe(false);
    markLoyaltyFlipSeen('user-1');

    expect(otherCardListener).toHaveBeenCalledTimes(1);
    expect(otherCardListener).toHaveReturnedWith(true);
    expect(hasSeenLoyaltyFlip('user-1')).toBe(true);
  });
});
