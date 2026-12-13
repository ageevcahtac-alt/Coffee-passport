'use client';

import { isRateLimitError, mapAuthErrorMessage } from '@/lib/auth/authError';
import { getBrowserSupabaseClient } from '@/lib/supabase/browserClient';

export const RESEND_CONFIRMATION_SENT_MESSAGE = 'Отправлено! Проверь почту ещё раз через минуту';
export const RESEND_CONFIRMATION_RATE_LIMIT_MESSAGE = 'Слишком много попыток — подожди пару минут и попробуй снова';
export const RESEND_CONFIRMATION_FAILED_MESSAGE = 'Не удалось отправить письмо. Попробуй ещё раз.';
export const RESEND_COOLDOWN_SECONDS = 60;

export type ResendConfirmationResult = { ok: true } | { ok: false; error: string };

export async function resendSignupConfirmation(email: string): Promise<ResendConfirmationResult> {
  const trimmed = email.trim();
  if (!trimmed) return { ok: false, error: RESEND_CONFIRMATION_FAILED_MESSAGE };

  try {
    const { error } = await getBrowserSupabaseClient().auth.resend({
      type: 'signup',
      email: trimmed,
    });
    if (error) {
      if (isRateLimitError(error)) {
        return { ok: false, error: RESEND_CONFIRMATION_RATE_LIMIT_MESSAGE };
      }
      return { ok: false, error: mapAuthErrorMessage(error, RESEND_CONFIRMATION_FAILED_MESSAGE) };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Нет связи с сервером. Проверь интернет и попробуй ещё раз.' };
  }
}

export interface ResendState {
  busy: boolean;
  sent: boolean;
  cooldownLeft: number;
  error: string;
}

export const INITIAL_RESEND_STATE: ResendState = {
  busy: false,
  sent: false,
  cooldownLeft: 0,
  error: '',
};

export function resendConfirmationDisabled(state: ResendState): boolean {
  return state.busy || state.cooldownLeft > 0;
}

export type ResendAction =
  | { type: 'start' }
  | { type: 'success' }
  | { type: 'failure'; error: string }
  | { type: 'tick' };

export function resendReducer(state: ResendState, action: ResendAction): ResendState {
  switch (action.type) {
    case 'start':
      return { ...state, busy: true, error: '' };
    case 'success':
      return { busy: false, sent: true, cooldownLeft: RESEND_COOLDOWN_SECONDS, error: '' };
    case 'failure':
      return { ...state, busy: false, error: action.error };
    case 'tick':
      return state.cooldownLeft <= 1
        ? { ...state, cooldownLeft: 0 }
        : { ...state, cooldownLeft: state.cooldownLeft - 1 };
  }
}
