import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EnthusiastAuthForm } from './EnthusiastAuthForm';

vi.mock('@/app/auth/actions', () => ({
  signInWithPassword: async () => '',
  signUpWithPassword: async () => '',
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

describe('EnthusiastAuthForm — двойной ввод пароля при регистрации', () => {
  it('в регистрации есть поле «Повторите пароль» с name="confirmation"', () => {
    const html = renderToStaticMarkup(createElement(EnthusiastAuthForm, { initialMode: 'signup' }));
    expect(html).toContain('Повторите пароль');
    expect(html).toContain('id="enthusiast-password-confirmation"');
    expect(html).toContain('name="confirmation"');
  });

  it('на входе поля «Повторите пароль» нет', () => {
    const html = renderToStaticMarkup(createElement(EnthusiastAuthForm, { initialMode: 'login' }));
    expect(html).not.toContain('Повторите пароль');
    expect(html).not.toContain('name="confirmation"');
  });
});

describe('EnthusiastAuthForm — нейтральные плейсхолдеры пароля без точек', () => {
  it('пустое поле пароля на входе показывает текст, а не буллеты', () => {
    const html = renderToStaticMarkup(createElement(EnthusiastAuthForm, { initialMode: 'login' }));
    expect(html).toContain('placeholder="Введите пароль"');
    expect(html).not.toContain('••••');
  });

  it('пустые поля пароля в регистрации показывают текст, а не буллеты', () => {
    const html = renderToStaticMarkup(createElement(EnthusiastAuthForm, { initialMode: 'signup' }));
    expect(html).toContain('placeholder="Придумайте пароль"');
    expect(html).toContain('placeholder="Повторите пароль"');
    expect(html).not.toContain('••••');
  });
});
