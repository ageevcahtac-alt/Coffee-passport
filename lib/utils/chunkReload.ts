export const CHUNK_RELOAD_FLAG_KEY = 'coffee-passport:chunk-reload-attempted';
export const CHUNK_RELOAD_RESET_MS = 8_000;

const CHUNK_ERROR_PATTERN =
  /ChunkLoadError|Loading (?:CSS )?chunk \S+ failed|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Application error: a client-side exception has occurred/i;

export function isChunkLoadError(reason: unknown): boolean {
  if (!reason) return false;
  if (typeof reason === 'string') return CHUNK_ERROR_PATTERN.test(reason);
  if (typeof reason === 'object') {
    const candidate = reason as { name?: unknown; message?: unknown };
    if (candidate.name === 'ChunkLoadError') return true;
    if (typeof candidate.message === 'string' && CHUNK_ERROR_PATTERN.test(candidate.message)) return true;
  }
  return false;
}

// Version skew серверных экшенов: вкладка со старым бандлом шлёт server action,
// новый деплой его не знает → Next бросает «Failed to find Server Action» (action-handler.js);
// «Invalid Server Actions request.» — блок Origin/Host mismatch, лечится тем же свежим
// бандлом. Обе лечатся одиночным reload (флаг — общий с ChunkLoadError).
// Регистр точный: сообщения Next фиксированные, case-insensitive ловил бы ложные совпадения.
const SERVER_ACTION_SKEW_PATTERN = /Invalid Server Actions request|Failed to find Server Action/;

export function isServerActionSkewError(reason: unknown): boolean {
  if (!reason) return false;
  if (typeof reason === 'string') return SERVER_ACTION_SKEW_PATTERN.test(reason);
  if (typeof reason === 'object') {
    const candidate = reason as { message?: unknown };
    if (typeof candidate.message === 'string' && SERVER_ACTION_SKEW_PATTERN.test(candidate.message)) {
      return true;
    }
  }
  return false;
}

// Ошибка загрузки статического чанка Next (<script src="/_next/static/...">
// или <link href="/_next/static/...">) приходит в capture-фазе window.error
// с event.target = элемент, без message.
export function isChunkResourceError(event: {
  target?: unknown;
  message?: unknown;
  error?: unknown;
}): boolean {
  if (isChunkLoadError(event.error) || (typeof event.message === 'string' && isChunkLoadError(event.message))) {
    return true;
  }
  const target = event.target as { tagName?: unknown; src?: unknown; href?: unknown } | null | undefined;
  if (!target || typeof target.tagName !== 'string') return false;
  const tag = target.tagName.toUpperCase();
  if (tag !== 'SCRIPT' && tag !== 'LINK') return false;
  const url = typeof target.src === 'string' ? target.src : typeof target.href === 'string' ? target.href : '';
  return url.includes('/_next/static/');
}

type FlagStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// Ровно ОДИН принудительный reload на сессию вкладки. Если sessionStorage
// недоступен или уже помечен — reload запрещён (иначе возможен цикл).
export function tryChunkReload(storage: FlagStorage | null | undefined, reload: () => void): boolean {
  if (!storage) return false;
  try {
    if (storage.getItem(CHUNK_RELOAD_FLAG_KEY) === '1') return false;
    storage.setItem(CHUNK_RELOAD_FLAG_KEY, '1');
  } catch {
    return false;
  }
  reload();
  return true;
}

export function clearChunkReloadFlag(storage: FlagStorage | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(CHUNK_RELOAD_FLAG_KEY);
  } catch {
    // Хранилище недоступно — флаг и так не читается.
  }
}
