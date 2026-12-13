'use client';

import { useState, type FormEvent } from 'react';
import { signInWithPassword, signUpWithPassword } from '@/app/auth/actions';
import { CONSENT_PD_REQUIRED_MESSAGE } from '@/lib/auth/consent';
import {
  PASSWORD_RESET_SENT_MESSAGE,
  requestPasswordReset,
} from '@/lib/auth/passwordRecovery';
import { PASSWORDS_MISMATCH_MESSAGE, passwordsMatch } from '@/lib/auth/passwordValidation';
import { PasswordInput } from '@/components/shared/PasswordInput';

const fieldClasses =
  'rounded-md border border-powder-line bg-surface px-4 py-3 text-base ' +
  'text-ink placeholder:text-ink-dim focus:border-coral-cta';

const checkboxClasses = 'mt-0.5 h-5 w-5 shrink-0 accent-coral-cta';

// Default entry point on the landing page — Кофейный энтузиаст only (see
// app/(site)/page.tsx). Coffee shop / roaster accounts are onboarded
// through BecomePartnerSection's lead form below this, not through
// self-serve signup.
//
// Also reused, unchanged in behavior for the homepage, by /auth/login (see
// docs/reports/IDENTITY_SESSION_CONTINUITY_IMPLEMENTATION.md) — the only previously-
// missing signup path reachable from a guest already on the Public
// Passport. `next`/`errorRedirect` default to this component's original
// hardcoded values, so the homepage call site (which passes neither) is
// byte-for-byte unaffected; /auth/login passes both so a successful
// login/signup returns the guest to wherever they came from instead of
// always landing on /journey.
//
// Согласия (152-ФЗ) — только в режиме регистрации: обязательный чекбокс на
// обработку ПДн (без него кнопка disabled, a Enter обрезается в onSubmit —
// серверный action дублирует проверку) и добровольный на уведомления.
// Галочки по умолчанию сняты: предустановленная галочка не считается согласием.
export function EnthusiastAuthForm({
  error,
  next = '/journey',
  errorRedirect = '/',
  initialMode = 'login',
}: {
  error?: string;
  next?: string;
  errorRedirect?: string;
  initialMode?: 'login' | 'signup';
}) {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [consentPd, setConsentPd] = useState(false);
  const [consentNotifications, setConsentNotifications] = useState(false);
  const [consentError, setConsentError] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [resetError, setResetError] = useState('');

  function switchMode(nextMode: 'login' | 'signup' | 'forgot') {
    setMode(nextMode);
    setPasswordError('');
    setResetSent(false);
    setResetError('');
  }

  async function handleForgotSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (resetBusy || resetSent) return;
    setResetBusy(true);
    setResetError('');
    const result = await requestPasswordReset(email, window.location.origin);
    setResetBusy(false);
    if (result.ok) {
      setResetSent(true);
    } else {
      setResetError(result.error);
    }
  }

  // Обход кнопки через клавиатуру: с disabled-кнопкой браузер глушит implicit
  // submission (Enter в поле ничего не шлёт), поэтому ловим Enter сами —
  // показываем inline-ошибку, до server action дело по-прежнему не доходит.
  function handleKeyDown(event: React.KeyboardEvent<HTMLFormElement>) {
    if (event.key !== 'Enter' || mode !== 'signup') return;
    if (!consentPd) {
      event.preventDefault();
      setConsentError(true);
      return;
    }
    if (!passwordsMatch(password, confirmation)) {
      event.preventDefault();
      setPasswordError(PASSWORDS_MISMATCH_MESSAGE);
    }
  }

  // Обход кнопки через отправку формы (если браузер всё же решит сабмитить):
  // без обязательного согласия или при разных паролях сабмит обрезаем здесь —
  // signUp не вызывается (серверный action повторяет обе проверки).
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (mode !== 'signup') return;
    if (!consentPd) {
      event.preventDefault();
      setConsentError(true);
      return;
    }
    if (!passwordsMatch(password, confirmation)) {
      event.preventDefault();
      setPasswordError(PASSWORDS_MISMATCH_MESSAGE);
    }
  }

  return (
    <div className="max-w-sm mx-auto w-full rounded-md border border-powder-line bg-surface p-6">
      {mode !== 'forgot' && (
        <div className="flex rounded-md border border-powder-line p-1 mb-6">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`flex-1 rounded-md py-2.5 min-h-11 text-base font-body font-medium transition-colors
                        ${mode === 'login' ? 'bg-coral-cta text-surface' : 'text-ink-dim'}`}
          >
            Войти
          </button>
          <button
            type="button"
            onClick={() => switchMode('signup')}
            className={`flex-1 rounded-md py-2.5 min-h-11 text-base font-body font-medium transition-colors
                        ${mode === 'signup' ? 'bg-coral-cta text-surface' : 'text-ink-dim'}`}
          >
            Регистрация
          </button>
        </div>
      )}

      {mode === 'forgot' ? (
        <form onSubmit={handleForgotSubmit} className="flex flex-col gap-3">
          <p className="font-display text-lg text-ink">Восстановление пароля</p>
          <p className="text-base text-ink-dim">
            Введите email от аккаунта — пришлём ссылку, чтобы задать новый пароль.
          </p>
          <label htmlFor="enthusiast-reset-email" className="text-sm uppercase tracking-widest2 text-ink-dim mt-1">
            Email
          </label>
          <input
            id="enthusiast-reset-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={resetBusy || resetSent}
            placeholder="you@example.com"
            className={fieldClasses}
          />
          {resetSent && (
            <p role="status" className="text-sm text-success">
              {PASSWORD_RESET_SENT_MESSAGE}
            </p>
          )}
          {resetError && (
            <p role="alert" className="text-sm text-error">
              {resetError}
            </p>
          )}
          <button
            type="submit"
            disabled={resetBusy || resetSent || !email.trim()}
            className="mt-2 inline-flex items-center justify-center min-h-11 rounded-md bg-coral-cta
                       text-surface font-body font-medium text-base px-6 py-4
                       transition-colors hover:bg-coral-cta-hover disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {resetBusy ? 'Отправляем…' : resetSent ? 'Письмо отправлено' : 'Отправить ссылку'}
          </button>
          <button
            type="button"
            onClick={() => switchMode('login')}
            className="inline-flex items-center justify-center min-h-11 px-2 text-base text-ink-dim underline underline-offset-2 hover:text-ink self-center mt-1"
          >
            ← Назад ко входу
          </button>
        </form>
      ) : (
      <form
        action={mode === 'login' ? signInWithPassword : signUpWithPassword}
        onSubmit={handleSubmit}
        onKeyDown={handleKeyDown}
        className="flex flex-col gap-3"
      >
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="errorRedirect" value={errorRedirect} />

        <label htmlFor="enthusiast-email" className="text-sm uppercase tracking-widest2 text-ink-dim">
          Email
        </label>
        <input
          id="enthusiast-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          className={fieldClasses}
        />

        <div className="flex items-baseline justify-between gap-2 mt-1">
          <label
            htmlFor="enthusiast-password"
            className="text-sm uppercase tracking-widest2 text-ink-dim"
          >
            Пароль
          </label>
          {mode === 'login' && (
            <button
              type="button"
              onClick={() => switchMode('forgot')}
              className="inline-flex items-center min-h-11 -my-3 px-1 text-sm text-ink-dim underline underline-offset-2 hover:text-ink"
            >
              Забыли пароль?
            </button>
          )}
        </div>
        <PasswordInput
          id="enthusiast-password"
          name="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          required
          minLength={6}
          value={password}
          onChange={(event) => {
            const value = event.target.value;
            setPassword(value);
            if (passwordError && passwordsMatch(value, confirmation)) setPasswordError('');
          }}
          placeholder={mode === 'login' ? 'Введите пароль' : 'Придумайте пароль'}
          className={fieldClasses}
        />

        {mode === 'signup' && (
          <>
            <label
              htmlFor="enthusiast-password-confirmation"
              className="text-sm uppercase tracking-widest2 text-ink-dim mt-1"
            >
              Повторите пароль
            </label>
            <PasswordInput
              id="enthusiast-password-confirmation"
              name="confirmation"
              autoComplete="new-password"
              required
              minLength={6}
              value={confirmation}
              onChange={(event) => {
                const value = event.target.value;
                setConfirmation(value);
                if (passwordError && passwordsMatch(password, value)) setPasswordError('');
              }}
              aria-invalid={Boolean(passwordError)}
              aria-describedby={passwordError ? 'enthusiast-password-confirmation-error' : undefined}
              placeholder="Повторите пароль"
              className={fieldClasses}
            />
            {passwordError && (
              <p id="enthusiast-password-confirmation-error" role="alert" className="text-sm text-error">
                {passwordError}
              </p>
            )}
          </>
        )}

        {error && <p role="alert" className="text-sm text-turquoise-deep">{error}</p>}

        {mode === 'signup' && (
          <div className="flex flex-col gap-2.5 mt-1">
            <label className="flex items-start gap-2 text-sm text-ink cursor-pointer">
              <input
                id="enthusiast-consent-pd"
                name="consent_pd"
                type="checkbox"
                checked={consentPd}
                onChange={(event) => {
                  setConsentPd(event.target.checked);
                  if (event.target.checked) setConsentError(false);
                }}
                aria-invalid={consentError}
                aria-describedby={consentError ? 'enthusiast-consent-pd-error' : undefined}
                className={checkboxClasses}
              />
              <span>
                Я соглашаюсь с{' '}
                <a
                  href="/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block py-1 underline underline-offset-2 hover:text-ink"
                >
                  условиями обработки персональных данных
                </a>
              </span>
            </label>
            {consentError && (
              <p id="enthusiast-consent-pd-error" role="alert" className="text-sm text-turquoise-deep">
                {CONSENT_PD_REQUIRED_MESSAGE}
              </p>
            )}
            <label className="flex items-start gap-2 text-sm text-ink cursor-pointer">
              <input
                id="enthusiast-consent-notifications"
                name="consent_notifications"
                type="checkbox"
                checked={consentNotifications}
                onChange={(event) => setConsentNotifications(event.target.checked)}
                className={checkboxClasses}
              />
              <span>Хочу получать уведомления о заказах, бонусах и акциях на email</span>
            </label>
            <p className="text-sm text-ink-dim -mt-0.5 pl-7">
              Если снять галочку, вы можете пропустить важную информацию о начислении
              зёрен, статусах заказов и акциях
            </p>
          </div>
        )}

        <button
          type="submit"
          disabled={mode === 'signup' && !consentPd}
          className={`mt-3 inline-flex items-center justify-center min-h-11 rounded-md bg-coral-cta
                     text-surface font-body font-medium text-base px-6 py-4
                     transition-colors
                     ${mode === 'signup' && !consentPd ? 'opacity-50 cursor-not-allowed' : 'hover:bg-coral-cta-hover'}`}
        >
          {mode === 'login' ? 'Войти в дневник вкуса' : 'Создать аккаунт энтузиаста'}
        </button>
      </form>
      )}
    </div>
  );
}
