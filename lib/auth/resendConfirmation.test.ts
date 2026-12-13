import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  INITIAL_RESEND_STATE,
  RESEND_CONFIRMATION_FAILED_MESSAGE,
  RESEND_CONFIRMATION_RATE_LIMIT_MESSAGE,
  RESEND_CONFIRMATION_SENT_MESSAGE,
  RESEND_COOLDOWN_SECONDS,
  resendConfirmationDisabled,
  resendReducer,
  resendSignupConfirmation,
  type ResendState,
} from './resendConfirmation';

const mocks = vi.hoisted(() => ({ resend: vi.fn() }));
vi.mock('@/lib/supabase/browserClient', () => ({
  getBrowserSupabaseClient: () => ({ auth: { resend: mocks.resend } }),
}));

describe('resendSignupConfirmation', () => {
  beforeEach(() => {
    mocks.resend.mockReset();
  });

  it('calls supabase.auth.resend with type signup and trimmed email', async () => {
    mocks.resend.mockResolvedValue({ data: {}, error: null });
    const result = await resendSignupConfirmation('  guest@example.test ');
    expect(result).toEqual({ ok: true });
    expect(mocks.resend).toHaveBeenCalledWith({ type: 'signup', email: 'guest@example.test' });
  });

  it('does not call Supabase for an empty email', async () => {
    const result = await resendSignupConfirmation('   ');
    expect(result).toEqual({ ok: false, error: RESEND_CONFIRMATION_FAILED_MESSAGE });
    expect(mocks.resend).not.toHaveBeenCalled();
  });

  it('maps HTTP 429 to the friendly rate-limit message', async () => {
    mocks.resend.mockResolvedValue({ data: null, error: { status: 429, message: 'Too many requests' } });
    const result = await resendSignupConfirmation('guest@example.test');
    expect(result).toEqual({ ok: false, error: RESEND_CONFIRMATION_RATE_LIMIT_MESSAGE });
    expect(RESEND_CONFIRMATION_RATE_LIMIT_MESSAGE).toBe('Слишком много попыток — подожди пару минут и попробуй снова');
  });

  it('maps over_email_send_rate_limit code to the rate-limit message', async () => {
    mocks.resend.mockResolvedValue({
      data: null,
      error: { status: 400, code: 'over_email_send_rate_limit', message: 'Email rate limit exceeded' },
    });
    const result = await resendSignupConfirmation('guest@example.test');
    expect(result).toEqual({ ok: false, error: RESEND_CONFIRMATION_RATE_LIMIT_MESSAGE });
  });

  it('uses mapAuthErrorMessage for other Supabase errors', async () => {
    mocks.resend.mockResolvedValue({ data: null, error: { status: 400, message: 'Signup disabled' } });
    const result = await resendSignupConfirmation('guest@example.test');
    expect(result).toEqual({ ok: false, error: 'Signup disabled' });
  });

  it('returns a connection error when fetch throws', async () => {
    mocks.resend.mockRejectedValue(new Error('network down'));
    const result = await resendSignupConfirmation('guest@example.test');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('Нет связи с сервером');
  });
});

describe('resendReducer', () => {
  it('success starts a 60-second disabled cooldown with the sent status', () => {
    const started = resendReducer(INITIAL_RESEND_STATE, { type: 'start' });
    expect(resendConfirmationDisabled(started)).toBe(true);

    const sent = resendReducer(started, { type: 'success' });
    expect(sent).toEqual({ busy: false, sent: true, cooldownLeft: 60, error: '' });
    expect(RESEND_COOLDOWN_SECONDS).toBe(60);
    expect(RESEND_CONFIRMATION_SENT_MESSAGE).toBe('Отправлено! Проверь почту ещё раз через минуту');
    expect(resendConfirmationDisabled(sent)).toBe(true);

    let current: ResendState = sent;
    for (let i = 0; i < 59; i += 1) current = resendReducer(current, { type: 'tick' });
    expect(current.cooldownLeft).toBe(1);
    expect(resendConfirmationDisabled(current)).toBe(true);

    current = resendReducer(current, { type: 'tick' });
    expect(current.cooldownLeft).toBe(0);
    expect(resendConfirmationDisabled(current)).toBe(false);
    expect(resendReducer(current, { type: 'tick' }).cooldownLeft).toBe(0);
  });

  it('failure stops busy state and keeps the button enabled', () => {
    const started = resendReducer(INITIAL_RESEND_STATE, { type: 'start' });
    const failed = resendReducer(started, { type: 'failure', error: RESEND_CONFIRMATION_RATE_LIMIT_MESSAGE });
    expect(failed).toEqual({
      busy: false,
      sent: false,
      cooldownLeft: 0,
      error: RESEND_CONFIRMATION_RATE_LIMIT_MESSAGE,
    });
    expect(resendConfirmationDisabled(failed)).toBe(false);
  });
});
