'use client';

import { createClient } from '@supabase/supabase-js';
import { mapAuthErrorMessage } from '@/lib/auth/authError';

export const PASSWORD_RESET_SENT_MESSAGE = 'Письмо со ссылкой отправлено — проверьте почту';
export const PASSWORD_RESET_FAILED_MESSAGE = 'Не удалось отправить письмо. Попробуйте ещё раз.';

const PRODUCTION_RECOVERY_URL = 'https://coffeepassport.ru/auth/confirmed';

// На проде /auth/confirmed отдаёт nginx (deploy/timeweb/auth-confirmed.html),
// а GOTRUE_SITE_URL равен https://coffeepassport.ru/auth/confirmed — этот URL
// всегда разрешён GoTrue. Для остальных origin (localhost/preview) сохраняем
// их origin, чтобы не уводить локальную разработку на прод.
export function passwordRecoveryRedirectUrl(origin?: string | null): string {
  if (!origin) return PRODUCTION_RECOVERY_URL;
  try {
    const url = new URL(origin);
    if (url.hostname === 'coffeepassport.ru' || url.hostname === '147.45.102.186') {
      return PRODUCTION_RECOVERY_URL;
    }
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return `${url.origin}/auth/confirmed`;
    }
    return PRODUCTION_RECOVERY_URL;
  } catch {
    return PRODUCTION_RECOVERY_URL;
  }
}

export type PasswordResetResult = { ok: true } | { ok: false; error: string };

// Отдельный одноразовый клиент с flowType 'implicit': createBrowserClient из
// @supabase/ssr жёстко задаёт flowType 'pkce', при котором GoTrue возвращает
// на /auth/confirmed?code=…, а статика пересылает код в /auth/callback — гость
// входил бы без формы нового пароля. Implicit-ссылка (#access_token&type=recovery)
// открывает форму нового пароля на /auth/confirmed (принятый recover-флоу).
// persistSession/detectSessionInUrl выключены, чтобы не трогать текущую сессию.
export async function requestPasswordReset(
  email: string,
  origin?: string | null
): Promise<PasswordResetResult> {
  const trimmed = email.trim();
  if (!trimmed) return { ok: false, error: 'Введите email.' };

  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: {
          flowType: 'implicit',
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      }
    );
    const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
      redirectTo: passwordRecoveryRedirectUrl(origin),
    });
    if (error) return { ok: false, error: mapAuthErrorMessage(error, PASSWORD_RESET_FAILED_MESSAGE) };
    return { ok: true };
  } catch {
    return { ok: false, error: 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.' };
  }
}
