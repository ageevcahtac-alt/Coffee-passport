import { describe, expect, it } from 'vitest';
import { generateUuid, IDEMPOTENCY_RETRY_WINDOW_MS, resolveAttemptKey } from './id';

describe('generateUuid', () => {
  it('возвращает валидный UUID v4 и уникальные значения', () => {
    const a = generateUuid();
    const b = generateUuid();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
  });
});

describe('resolveAttemptKey — жизненный цикл ключа идемпотентности (п.7, Codex r1–r2)', () => {
  const now = Date.parse('2026-12-10T12:00:00.000Z');

  it('повтор той же операции в окне retry сохраняет ключ (даже после закрытия карточки)', () => {
    const first = resolveAttemptKey(null, 'guest-1:shop-x:consume:earn:400:0:0', now);
    const retry = resolveAttemptKey(first, 'guest-1:shop-x:consume:earn:400:0:0', now + 60_000);
    expect(retry).toBe(first);
  });

  it('изменение суммы, плана или гостя выдаёт новый ключ', () => {
    const first = resolveAttemptKey(null, 'guest-1:shop-x:sell:1000', now);
    expect(resolveAttemptKey(first, 'guest-1:shop-x:sell:1500', now + 1000).key).not.toBe(first.key);
    expect(resolveAttemptKey(first, 'guest-1:shop-x:consume:earn:400:0:0', now + 1000).key).not.toBe(first.key);
    expect(resolveAttemptKey(first, 'guest-2:shop-x:sell:1000', now + 1000).key).not.toBe(first.key);
  });

  it('после истечения окна retry та же операция получает новый ключ', () => {
    const first = resolveAttemptKey(null, 'guest-1:shop-x:consume:earn:400:0:0', now);
    const later = resolveAttemptKey(first, 'guest-1:shop-x:consume:earn:400:0:0', now + IDEMPOTENCY_RETRY_WINDOW_MS + 1);
    expect(later.key).not.toBe(first.key);
  });
});
