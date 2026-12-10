// Первый вход нового гостя → экран «Лояльность» вместо «карты путешествий».
// Без миграции БД: возраст аккаунта берём из auth.users.created_at (его и так
// возвращает supabase.auth.getUser()), а одноразовый флаг «экран лояльности
// уже показан» храним в localStorage по конвенции lib/journey/profileSeenFlag.ts,
// в разрезе userId (на одном устройстве могут входить разные гости).
// Старые аккаунты (старше NEW_GUEST_WINDOW_MS) и повторные входы после показа
// /loyalty ведут себя ровно как раньше.

export const NEW_GUEST_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const CLOCK_SKEW_TOLERANCE_MS = 60_000;
const KEY_PREFIX = 'coffee-passport:loyalty-first-visit:';

export function isNewGuestAccount(createdAt: string | null | undefined, now: number = Date.now()): boolean {
  if (!createdAt) return false;
  const createdMs = Date.parse(createdAt);
  if (Number.isNaN(createdMs)) return false;
  const age = now - createdMs;
  return age >= -CLOCK_SKEW_TOLERANCE_MS && age <= NEW_GUEST_WINDOW_MS;
}

export function hasSeenLoyaltyFirstVisit(userId: string): boolean {
  try {
    return window.localStorage.getItem(`${KEY_PREFIX}${userId}`) === '1';
  } catch {
    return false;
  }
}

export function markLoyaltyFirstVisitSeen(userId: string): void {
  try {
    window.localStorage.setItem(`${KEY_PREFIX}${userId}`, '1');
  } catch {
    // Хранилище недоступно — просто не запоминаем показ, без сбоя навигации.
  }
}

export function shouldOpenLoyaltyFirst(
  userId: string,
  createdAt: string | null | undefined,
  now?: number
): boolean {
  return isNewGuestAccount(createdAt, now) && !hasSeenLoyaltyFirstVisit(userId);
}
