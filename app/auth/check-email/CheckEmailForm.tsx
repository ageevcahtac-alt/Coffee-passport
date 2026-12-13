'use client';

import { useEffect, useReducer } from 'react';
import Link from 'next/link';
import {
  INITIAL_RESEND_STATE,
  RESEND_CONFIRMATION_SENT_MESSAGE,
  resendConfirmationDisabled,
  resendReducer,
  resendSignupConfirmation,
  type ResendState,
} from '@/lib/auth/resendConfirmation';

export function CheckEmailForm({
  email,
  initialState = INITIAL_RESEND_STATE,
}: {
  email: string | null;
  initialState?: ResendState;
}) {
  const [state, dispatch] = useReducer(resendReducer, initialState);
  const coolingDown = state.cooldownLeft > 0;

  useEffect(() => {
    if (!coolingDown) return;
    const timer = window.setInterval(() => dispatch({ type: 'tick' }), 1000);
    return () => window.clearInterval(timer);
  }, [coolingDown]);

  async function handleResend() {
    if (!email || resendConfirmationDisabled(state)) return;
    dispatch({ type: 'start' });
    const result = await resendSignupConfirmation(email);
    if (result.ok) dispatch({ type: 'success' });
    else dispatch({ type: 'failure', error: result.error });
  }

  const disabled = resendConfirmationDisabled(state);

  return (
    <div className="flex flex-col gap-4">
      {state.sent && (
        <p role="status" className="text-sm text-success">
          {RESEND_CONFIRMATION_SENT_MESSAGE}
        </p>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-error">
          {state.error}
        </p>
      )}
      {email && (
        <button
          type="button"
          onClick={handleResend}
          disabled={disabled}
          className="inline-flex items-center justify-center w-full min-h-11 rounded-md bg-coral-cta
                     text-surface font-body font-medium text-base px-6 py-3.5
                     transition-colors hover:bg-coral-cta-hover disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {state.busy
            ? 'Отправляем…'
            : coolingDown
              ? `Отправить письмо ещё раз (${state.cooldownLeft} с)`
              : 'Отправить письмо ещё раз'}
        </button>
      )}
      <Link
        href="/auth/login"
        className="inline-flex items-center justify-center min-h-11 self-center px-2 text-sm text-ink-dim
                   underline underline-offset-2 hover:text-ink transition-colors"
      >
        Вернуться ко входу
      </Link>
    </div>
  );
}
