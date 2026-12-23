'use client';

import { useEffect } from 'react';
import {
  CHUNK_RELOAD_RESET_MS,
  clearChunkReloadFlag,
  isChunkLoadError,
  isChunkResourceError,
  isServerActionSkewError,
  tryChunkReload,
} from '@/lib/utils/chunkReload';

// После деплоя старые вкладки ссылаются на уже удалённые чанки /_next/static/*.
// Один принудительный reload подтягивает свежую сборку; флаг в sessionStorage
// запрещает повторный reload, если проблема не в устаревшей вкладке. Флаг
// сбрасывается только после CHUNK_RELOAD_RESET_MS стабильной работы страницы —
// если чанк падает снова сразу после reload, цикла не возникает.
export function ChunkReloadGuard() {
  useEffect(() => {
    let storage: Storage | null = null;
    try {
      storage = window.sessionStorage;
    } catch {
      storage = null;
    }

    const reloadOnce = () => {
      tryChunkReload(storage, () => window.location.reload());
    };

    const onError = (event: ErrorEvent) => {
      if (isChunkResourceError(event)) return reloadOnce();
      if (typeof event.message === 'string' && isServerActionSkewError(event.message)) reloadOnce();
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      if (isChunkLoadError(event.reason) || isServerActionSkewError(event.reason)) reloadOnce();
    };

    window.addEventListener('error', onError, true);
    window.addEventListener('unhandledrejection', onRejection);
    const resetTimer = window.setTimeout(() => clearChunkReloadFlag(storage), CHUNK_RELOAD_RESET_MS);

    return () => {
      window.removeEventListener('error', onError, true);
      window.removeEventListener('unhandledrejection', onRejection);
      window.clearTimeout(resetTimer);
    };
  }, []);

  return null;
}
