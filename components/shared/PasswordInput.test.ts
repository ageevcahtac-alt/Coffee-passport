import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PasswordInput } from './PasswordInput';

describe('PasswordInput', () => {
  it('по умолчанию скрывает пароль и показывает кнопку «Показать пароль»', () => {
    const html = renderToStaticMarkup(
      createElement(PasswordInput, { id: 'pw', name: 'password', placeholder: 'Введите пароль' })
    );

    expect(html).toContain('type="password"');
    expect(html).toContain('aria-label="Показать пароль"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('placeholder="Введите пароль"');
    expect(html).toContain('type="button"');
  });

  it('пробрасывает autoComplete, minLength, required и id для label', () => {
    const html = renderToStaticMarkup(
      createElement(PasswordInput, { id: 'new-password', autoComplete: 'new-password', minLength: 12, required: true })
    );

    expect(html).toContain('id="new-password"');
    expect(html).toContain('autoComplete="new-password"');
    expect(html).toContain('minLength="12"');
    expect(html).toContain('required=""');
  });
});
