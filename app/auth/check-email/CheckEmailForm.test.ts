import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  INITIAL_RESEND_STATE,
  RESEND_CONFIRMATION_RATE_LIMIT_MESSAGE,
  RESEND_CONFIRMATION_SENT_MESSAGE,
} from '@/lib/auth/resendConfirmation';
import CheckEmailPage from './page';
import { CheckEmailForm } from './CheckEmailForm';

vi.stubGlobal('React', React);

describe('/auth/check-email', () => {
  it('renders the email, heading, spam hint and resend button for a valid email', () => {
    const html = renderToStaticMarkup(
      CheckEmailPage({ searchParams: { email: 'guest@example.test' } })
    );
    expect(html).toContain('Проверь почту!');
    expect(html).toContain('Мы отправили письмо на guest@example.test.');
    expect(html).toContain('Подтвердить регистрацию'.toLowerCase());
    expect(html).toContain('войти в свой Кофейный паспорт');
    expect(html).toContain('в папку &quot;Спам&quot;.');
    expect(html).toContain('Отправить письмо ещё раз');
    expect(html).toContain('href="/auth/login"');
    expect(html).toContain('Вернуться ко входу');
    expect(html).not.toContain('bordeaux');
  });

  it('renders without an address and hides resend when the email query param is garbage', () => {
    const html = renderToStaticMarkup(
      CheckEmailPage({ searchParams: { email: '<script>alert(1)</script>' } })
    );
    expect(html).toContain('Проверь почту!');
    expect(html).toContain('Мы отправили письмо с ссылкой для подтверждения.');
    expect(html).not.toContain('Мы отправили письмо на');
    expect(html).not.toContain('Отправить письмо ещё раз');
    expect(html).toContain('Вернуться ко входу');
  });

  it('does not crash on a repeated email query param (array from Next.js)', () => {
    const html = renderToStaticMarkup(
      CheckEmailPage({ searchParams: { email: ['a@example.test', 'b@example.test'] } })
    );
    expect(html).toContain('Проверь почту!');
    expect(html).toContain('Мы отправили письмо с ссылкой для подтверждения.');
    expect(html).not.toContain('a@example.test');
    expect(html).not.toContain('Отправить письмо ещё раз');
  });

  it('after a successful resend shows the sent status and disables the button with the countdown', () => {
    const html = renderToStaticMarkup(
      React.createElement(CheckEmailForm, {
        email: 'guest@example.test',
        initialState: { ...INITIAL_RESEND_STATE, sent: true, cooldownLeft: 60 },
      })
    );
    expect(html).toContain(RESEND_CONFIRMATION_SENT_MESSAGE);
    expect(html).toContain('Отправлено! Проверь почту ещё раз через минуту');
    expect(html).toContain('role="status"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Отправить письмо ещё раз \(60 с\)<\/button>/);
  });

  it('on rate-limit renders the friendly retry-later alert and keeps the button enabled', () => {
    const html = renderToStaticMarkup(
      React.createElement(CheckEmailForm, {
        email: 'guest@example.test',
        initialState: { ...INITIAL_RESEND_STATE, error: RESEND_CONFIRMATION_RATE_LIMIT_MESSAGE },
      })
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('Слишком много попыток — подожди пару минут и попробуй снова');
    expect(html).not.toMatch(/<button[^>]*disabled=""/);
  });
});
