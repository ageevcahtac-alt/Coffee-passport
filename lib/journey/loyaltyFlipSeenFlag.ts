// Запоминает, что на этом устройстве гость уже переворачивал карту лояльности,
// поэтому анимированная подсказка «Нажми на карту — условия и ранги» больше
// не показывается. localStorage, а не sessionStorage, как в profileSeenFlag.ts:
// однажды открытые условия остаются открытыми и при возвращении днями позже.
// У вошедшего ключ в разрезе userId (на одном устройстве могут входить разные
// гости, как в lib/auth/firstLogin.ts), у гостя без userId — ключ устройства.
const KEY_PREFIX = 'coffee-passport:loyalty-flip-seen:';
const GUEST_KEY = 'coffee-passport:loyalty-flip-seen';
export const LOYALTY_FLIP_SEEN_EVENT = 'coffee-passport:loyalty-flip-seen-changed';

function key(userId?: string | null): string {
  return userId ? `${KEY_PREFIX}${userId}` : GUEST_KEY;
}

export function markLoyaltyFlipSeen(userId?: string | null): void {
  try {
    window.localStorage.setItem(key(userId), '1');
  } catch {
    // Хранилище недоступно — просто не запоминаем, без сбоя переворота карты.
  }
  // На экране может быть несколько карт кофеен: после первого переворота любой
  // из них подсказка скрывается сразу на всех, а не ждёт перезагрузки страницы.
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(LOYALTY_FLIP_SEEN_EVENT));
  }
}

export function hasSeenLoyaltyFlip(userId?: string | null): boolean {
  try {
    return window.localStorage.getItem(key(userId)) === '1';
  } catch {
    return false;
  }
}
