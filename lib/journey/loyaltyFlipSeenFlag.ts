// Запоминает, что на этом устройстве гость уже переворачивал карту лояльности.
// Флаг по-прежнему пишется при перевороте для совместимости со старыми клиентами,
// но показ подсказки «Нажми на карту — условия и ранги» в LoyaltyCardView от
// него больше не зависит (подсказка показывается при каждом входе на /loyalty).
// localStorage, а не sessionStorage, как в profileSeenFlag.ts. У вошедшего ключ
// в разрезе userId, у гостя без userId — ключ устройства.
const KEY_PREFIX = 'coffee-passport:loyalty-flip-seen:';
const GUEST_KEY = 'coffee-passport:loyalty-flip-seen';
export const LOYALTY_FLIP_SEEN_EVENT = 'coffee-passport:loyalty-flip-seen-changed';

// Фолбэк на время жизни вкладки, если localStorage заблокирован: иначе событие
// переворота на одной карте перечитало бы недоступное хранилище на остальных
// картах как «ещё не видели» и оставило бы на них хинт (Codex r1).
const seenInMemory = new Set<string>();

function key(userId?: string | null): string {
  return userId ? `${KEY_PREFIX}${userId}` : GUEST_KEY;
}

export function markLoyaltyFlipSeen(userId?: string | null): void {
  if (typeof window === 'undefined') return;
  const storageKey = key(userId);
  seenInMemory.add(storageKey);
  try {
    window.localStorage.setItem(storageKey, '1');
  } catch {
    // Хранилище недоступно — запоминаем хотя бы в пределах текущей вкладки.
  }
  // На экране может быть несколько карт кофеен: после первого переворота любой
  // из них подсказка скрывается сразу на всех, а не ждёт перезагрузки страницы.
  window.dispatchEvent(new Event(LOYALTY_FLIP_SEEN_EVENT));
}

export function hasSeenLoyaltyFlip(userId?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  const storageKey = key(userId);
  if (seenInMemory.has(storageKey)) return true;
  try {
    return window.localStorage.getItem(storageKey) === '1';
  } catch {
    return false;
  }
}
