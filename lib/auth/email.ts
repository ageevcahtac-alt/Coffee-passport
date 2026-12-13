const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;

// Query-параметр email на /auth/check-email контролируется ссылкой: показываем
// адрес только при валидном формате, иначе экран остаётся без адреса.
// Повторный параметр (?email=a&email=b) Next.js отдаёт массивом — отклоняем.
export function safeEmailParam(value: string | string[] | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_EMAIL_LENGTH) return null;
  return EMAIL_PATTERN.test(trimmed) ? trimmed : null;
}
