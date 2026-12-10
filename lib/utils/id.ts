// Shared id generator for every locally-created record that may also get
// written through to Supabase (recipes, checkins, equipment) — using a
// real UUID means the client-generated id IS the row's primary key once
// synced, so there's no separate "reconcile the optimistic id with the
// server id" step after a successful write.
export function generateId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  // Not a valid UUID — only reached in environments without crypto.randomUUID.
  // A Supabase write with this id will fail type-checking on the uuid
  // column and fall back to local-only, same as any other offline write.
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// Всегда валидный RFC 4122 UUID v4 — для серверных uuid-колонок (например,
// idempotency_key в loyalty_consume / loyalty_purchase_card, миграция 0056),
// где текстовый фолбэк generateId() не прошёл бы проверку типа uuid.
export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10).join('')}`;
}

export const IDEMPOTENCY_RETRY_WINDOW_MS = 10 * 60 * 1000;

export interface PendingAttempt {
  key: string;
  fingerprint: string;
  at: number;
}

// Ключ идемпотентности привязан к «отпечатку» операции (гость + кофейня +
// параметры чека/пополнения) и живёт IDEMPOTENCY_RETRY_WINDOW_MS, переживая
// закрытие и повторное сканирование карточки гостя (Codex r2): повтор той же
// операции после потери ответа идёт с тем же ключом. Изменение суммы/номинала
// или успешное завершение операции даёт новый ключ.
export function resolveAttemptKey(
  pending: PendingAttempt | null,
  fingerprint: string,
  now: number = Date.now()
): PendingAttempt {
  if (pending && pending.fingerprint === fingerprint && now - pending.at <= IDEMPOTENCY_RETRY_WINDOW_MS) {
    return pending;
  }
  return { key: generateUuid(), fingerprint, at: now };
}
