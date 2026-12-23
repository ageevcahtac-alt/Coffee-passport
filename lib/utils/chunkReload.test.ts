import { describe, expect, it, vi } from 'vitest';
import {
  CHUNK_RELOAD_FLAG_KEY,
  clearChunkReloadFlag,
  isChunkLoadError,
  isChunkResourceError,
  isServerActionSkewError,
  tryChunkReload,
} from './chunkReload';

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    map,
  };
}

describe('isChunkLoadError', () => {
  it('распознаёт ChunkLoadError и типовые сообщения динамических импортов после деплоя', () => {
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: 'Loading chunk 42 failed.' })).toBe(true);
    expect(isChunkLoadError(new Error('Loading CSS chunk 17 failed.'))).toBe(true);
    expect(isChunkLoadError('TypeError: Failed to fetch dynamically imported module: https://x/_next/static/chunks/1.js')).toBe(true);
    expect(isChunkLoadError({ message: 'Importing a module script failed.' })).toBe(true);
    expect(isChunkLoadError('Application error: a client-side exception has occurred')).toBe(true);
  });

  it('не срабатывает на обычные ошибки приложения и пустые значения', () => {
    expect(isChunkLoadError(new Error('Invalid login credentials'))).toBe(false);
    expect(isChunkLoadError(new TypeError('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });

  it('распознаёт ошибку загрузки <script>/<link> из /_next/static/', () => {
    expect(isChunkResourceError({ target: { tagName: 'SCRIPT', src: 'https://x/_next/static/chunks/app.js' } })).toBe(true);
    expect(isChunkResourceError({ target: { tagName: 'LINK', href: '/_next/static/css/app.css' } })).toBe(true);
    expect(isChunkResourceError({ target: { tagName: 'IMG', src: '/_next/static/media/logo.png' } })).toBe(false);
    expect(isChunkResourceError({ target: { tagName: 'SCRIPT', src: '/sw.js' } })).toBe(false);
  });
});

describe('isServerActionSkewError (version skew серверных экшенов)', () => {
  it('распознаёт сообщения Next о несовпадении деплоев (строка и объект ошибки)', () => {
    expect(isServerActionSkewError('Invalid Server Actions request')).toBe(true);
    expect(isServerActionSkewError('Error: Invalid Server Actions request.')).toBe(true);
    expect(isServerActionSkewError(new Error('Invalid Server Actions request'))).toBe(true);
    expect(isServerActionSkewError({ message: 'Invalid Server Actions request.' })).toBe(true);
    expect(isServerActionSkewError(new Error('Failed to find Server Action. This request might be from an older or newer deployment.'))).toBe(true);
    expect(isServerActionSkewError('Failed to find Server Action "abc". This request might be from an older or newer deployment.')).toBe(true);
    expect(isServerActionSkewError({ reason: 'Invalid Server Actions request' })).toBe(false);
  });

  it('не срабатывает на обычные ошибки и пустые значения', () => {
    expect(isServerActionSkewError(new Error('Invalid login credentials'))).toBe(false);
    expect(isServerActionSkewError(new Error('Loading chunk 42 failed.'))).toBe(false);
    expect(isServerActionSkewError('invalid server actions request')).toBe(false);
    expect(isServerActionSkewError(null)).toBe(false);
    expect(isServerActionSkewError(undefined)).toBe(false);
  });

  it('антицикл: skew-ошибка даёт ровно один reload на вкладку (тот же флаг sessionStorage)', () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    const onSkew = (reason: unknown) => {
      if (isServerActionSkewError(reason)) tryChunkReload(storage, reload);
    };

    onSkew(new Error('Invalid Server Actions request'));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.map.get(CHUNK_RELOAD_FLAG_KEY)).toBe('1');

    onSkew('Invalid Server Actions request');
    expect(reload).toHaveBeenCalledTimes(1);
  });
});


describe('гард от reload-цикла (sessionStorage)', () => {
  it('первый ChunkLoadError вызывает один reload и ставит флаг; повторный reload запрещён', () => {
    const storage = memoryStorage();
    const reload = vi.fn();

    expect(tryChunkReload(storage, reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.map.get(CHUNK_RELOAD_FLAG_KEY)).toBe('1');

    expect(tryChunkReload(storage, reload)).toBe(false);
    expect(tryChunkReload(storage, reload)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('сброс флага после успешной загрузки разрешает один reload при следующем деплое', () => {
    const storage = memoryStorage({ [CHUNK_RELOAD_FLAG_KEY]: '1' });
    const reload = vi.fn();

    clearChunkReloadFlag(storage);
    expect(tryChunkReload(storage, reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('без sessionStorage вслепую не перезагружает — защита от цикла важнее', () => {
    const reload = vi.fn();
    expect(tryChunkReload(null, reload)).toBe(false);
    const broken = {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
      removeItem: () => {},
    };
    expect(tryChunkReload(broken, reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
