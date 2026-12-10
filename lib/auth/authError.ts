export const RATE_LIMIT_MESSAGE = 'Слишком много попыток. Подождите несколько минут и попробуйте снова.';

export interface AuthErrorLike {
  status?: number;
  code?: string;
  message?: string;
}

// GoTrue при ограничении попыток отвечает HTTP 429 и/или кодами
// over_request_rate_limit / over_email_send_rate_limit, а в message пишет
// «Too many requests» / «rate limit». Такой ответ нельзя показывать как
// «неверный пароль» или молча глотать.
export function isRateLimitError(error: AuthErrorLike | null | undefined): boolean {
  if (!error) return false;
  if (error.status === 429) return true;
  const code = error.code?.toLowerCase() ?? '';
  if (code.includes('rate_limit') || code === 'too_many_requests') return true;
  const message = error.message?.toLowerCase() ?? '';
  return /rate[\s_-]?limit|too many requests|\b429\b/.test(message);
}

export function mapAuthErrorMessage(
  error: AuthErrorLike | null | undefined,
  fallback = 'Попробуйте ещё раз.'
): string {
  if (isRateLimitError(error)) return RATE_LIMIT_MESSAGE;
  return error?.message?.trim() || fallback;
}
