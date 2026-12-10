import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PASSWORD_RESET_SENT_MESSAGE,
  passwordRecoveryRedirectUrl,
  requestPasswordReset,
} from './passwordRecovery';

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), resetPasswordForEmail: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: mocks.createClient }));

describe('passwordRecoveryRedirectUrl', () => {
  it('на боевых хостах ведёт на GOTRUE_SITE_URL https://coffeepassport.ru/auth/confirmed', () => {
    expect(passwordRecoveryRedirectUrl('https://coffeepassport.ru')).toBe('https://coffeepassport.ru/auth/confirmed');
    expect(passwordRecoveryRedirectUrl('https://147.45.102.186')).toBe('https://coffeepassport.ru/auth/confirmed');
    expect(passwordRecoveryRedirectUrl(undefined)).toBe('https://coffeepassport.ru/auth/confirmed');
    expect(passwordRecoveryRedirectUrl('not a url')).toBe('https://coffeepassport.ru/auth/confirmed');
  });

  it('на localhost сохраняет origin', () => {
    expect(passwordRecoveryRedirectUrl('http://localhost:3000')).toBe('http://localhost:3000/auth/confirmed');
  });
});

describe('requestPasswordReset', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-test');
    mocks.resetPasswordForEmail.mockReset();
    mocks.createClient.mockReset().mockReturnValue({ auth: { resetPasswordForEmail: mocks.resetPasswordForEmail } });
  });

  it('вызывает resetPasswordForEmail с implicit-флоу и redirectTo на /auth/confirmed', async () => {
    mocks.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    const result = await requestPasswordReset('  guest@example.test  ', 'https://coffeepassport.ru');

    expect(result).toEqual({ ok: true });
    expect(PASSWORD_RESET_SENT_MESSAGE).toBe('Письмо со ссылкой отправлено — проверьте почту');
    expect(mocks.createClient).toHaveBeenCalledWith(
      'https://example.supabase.co',
      'anon-test',
      expect.objectContaining({
        auth: expect.objectContaining({ flowType: 'implicit', persistSession: false, detectSessionInUrl: false }),
      })
    );
    expect(mocks.resetPasswordForEmail).toHaveBeenCalledWith('guest@example.test', {
      redirectTo: 'https://coffeepassport.ru/auth/confirmed',
    });
  });

  it('пустой email не вызывает Supabase', async () => {
    const result = await requestPasswordReset('   ');
    expect(result.ok).toBe(false);
    expect(mocks.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('ошибка Supabase возвращается в UI, а не проглатывается', async () => {
    mocks.resetPasswordForEmail.mockResolvedValue({ data: null, error: { message: 'Email not confirmed' } });
    const result = await requestPasswordReset('guest@example.test');
    expect(result).toEqual({ ok: false, error: 'Email not confirmed' });
  });

  it('сетевой сбой возвращает понятную ошибку', async () => {
    mocks.resetPasswordForEmail.mockRejectedValue(new Error('fetch failed'));
    const result = await requestPasswordReset('guest@example.test');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('Нет связи с сервером');
  });
});
