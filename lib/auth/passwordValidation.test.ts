import { describe, expect, it } from 'vitest';
import { PASSWORDS_MISMATCH_MESSAGE, passwordsMatch } from './passwordValidation';

describe('passwordsMatch', () => {
  it('одинаковые непустые пароли совпадают', () => {
    expect(passwordsMatch('secret-123', 'secret-123')).toBe(true);
  });

  it('разные пароли не совпадают', () => {
    expect(passwordsMatch('secret-123', 'secret-124')).toBe(false);
  });

  it('пустой пароль не считается совпадением даже с пустым подтверждением', () => {
    expect(passwordsMatch('', '')).toBe(false);
    expect(passwordsMatch('secret-123', '')).toBe(false);
  });

  it('регистр и пробелы по краям значимы — пароль не триммится', () => {
    expect(passwordsMatch('Secret', 'secret')).toBe(false);
    expect(passwordsMatch('secret ', 'secret')).toBe(false);
  });

  it('текст ошибки понятный и по-русски', () => {
    expect(PASSWORDS_MISMATCH_MESSAGE).toBe('Пароли не совпадают. Проверьте оба поля.');
  });
});
