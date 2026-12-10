import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EnthusiastAuthForm } from './EnthusiastAuthForm';

vi.mock('@/app/auth/actions', () => ({
  signInWithPassword: vi.fn(),
  signUpWithPassword: vi.fn(),
}));

describe('EnthusiastAuthForm — восстановление пароля', () => {
  it('на входе есть ссылка «Забыли пароль?»', () => {
    const html = renderToStaticMarkup(createElement(EnthusiastAuthForm, { initialMode: 'login' }));
    expect(html).toContain('Забыли пароль?');
  });

  it('в регистрации ссылки «Забыли пароль?» нет', () => {
    const html = renderToStaticMarkup(createElement(EnthusiastAuthForm, { initialMode: 'signup' }));
    expect(html).not.toContain('Забыли пароль?');
  });
});
