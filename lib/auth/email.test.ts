import { describe, expect, it } from 'vitest';
import { safeEmailParam } from './email';

describe('safeEmailParam', () => {
  it('accepts a normal email and trims surrounding whitespace', () => {
    expect(safeEmailParam('guest@example.com')).toBe('guest@example.com');
    expect(safeEmailParam('  New.Guest+tag@Example.test  ')).toBe('New.Guest+tag@Example.test');
  });

  it('rejects garbage, missing values and malformed addresses', () => {
    for (const bad of [undefined, null, '', '   ', 'not-an-email', 'a@b', 'a b@c.d', '@example.com', 'a@.com', 'javascript:alert(1)']) {
      expect(safeEmailParam(bad)).toBeNull();
    }
  });

  it('rejects repeated query params delivered as an array (Codex r1)', () => {
    expect(safeEmailParam(['a@example.com', 'b@example.com'])).toBeNull();
    expect(safeEmailParam(['a@example.com'])).toBeNull();
  });

  it('rejects absurdly long input', () => {
    expect(safeEmailParam(`${'a'.repeat(250)}@example.com`)).toBeNull();
  });
});
