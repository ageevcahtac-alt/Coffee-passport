import { afterEach, describe, expect, it, vi } from 'vitest';

// Мок браузерного окружения для lib/pwa/install.ts (тесты идут в node-окружении
// vitest): минимальный window/navigator, которого хватает init() и
// detectInstalledApps(). window.navigator и глобальный navigator — разные
// объекты, как и в реальном браузере.
function stubBrowser({
  ua = '',
  getInstalledRelatedApps,
}: {
  ua?: string;
  getInstalledRelatedApps?: () => Promise<{ id?: string; url?: string }[]>;
} = {}) {
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    navigator: { userAgent: ua, platform: 'Win32', maxTouchPoints: 0 },
  });
  vi.stubGlobal('navigator', {
    userAgent: ua,
    ...(getInstalledRelatedApps ? { getInstalledRelatedApps } : {}),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('detectInstalledApps', () => {
  it('true, когда getInstalledRelatedApps нашёл наш манифест', async () => {
    stubBrowser({
      getInstalledRelatedApps: vi.fn().mockResolvedValue([
        { platform: 'webapp', url: 'https://coffeepassport.ru/manifest.webmanifest' },
      ]),
    });
    const { detectInstalledApps } = await import('./install');
    await expect(detectInstalledApps()).resolves.toBe(true);
  });

  it('true, когда совпал id вместо url', async () => {
    stubBrowser({
      getInstalledRelatedApps: vi
        .fn()
        .mockResolvedValue([{ platform: 'webapp', id: 'https://coffeepassport.ru/manifest.webmanifest' }]),
    });
    const { detectInstalledApps } = await import('./install');
    await expect(detectInstalledApps()).resolves.toBe(true);
  });

  it('false, когда установленных связанных приложений нет', async () => {
    stubBrowser({ getInstalledRelatedApps: vi.fn().mockResolvedValue([]) });
    const { detectInstalledApps } = await import('./install');
    await expect(detectInstalledApps()).resolves.toBe(false);
  });

  it('false, когда вернулись чужие приложения', async () => {
    stubBrowser({
      getInstalledRelatedApps: vi.fn().mockResolvedValue([{ platform: 'webapp', url: 'https://example.com/manifest.webmanifest' }]),
    });
    const { detectInstalledApps } = await import('./install');
    await expect(detectInstalledApps()).resolves.toBe(false);
  });

  it('false, когда API отсутствует (Firefox/Safari/незащищённый контекст)', async () => {
    stubBrowser();
    const { detectInstalledApps } = await import('./install');
    await expect(detectInstalledApps()).resolves.toBe(false);
  });

  it('false, когда API отклонил промис — без падений', async () => {
    stubBrowser({ getInstalledRelatedApps: vi.fn().mockRejectedValue(new Error('denied')) });
    const { detectInstalledApps } = await import('./install');
    await expect(detectInstalledApps()).resolves.toBe(false);
  });
});

describe('init: флаг installed в общем состоянии', () => {
  it('поднимает installed, когда приложение найдено', async () => {
    vi.resetModules();
    stubBrowser({
      getInstalledRelatedApps: vi.fn().mockResolvedValue([
        { platform: 'webapp', url: 'https://coffeepassport.ru/manifest.webmanifest' },
      ]),
    });
    const mod = await import('./install');
    const unsubscribe = mod.subscribeInstall(() => {});
    await vi.waitFor(() => expect(mod.getInstallState().installed).toBe(true));
    unsubscribe();
  });

  it('installed остаётся false без API', async () => {
    vi.resetModules();
    stubBrowser();
    const mod = await import('./install');
    mod.subscribeInstall(() => {})();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mod.getInstallState().installed).toBe(false);
  });

  it('флаги браузера считаются из UA при init', async () => {
    vi.resetModules();
    stubBrowser({
      ua: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 YaBrowser/24.10.0.0 Mobile Safari/537.36',
    });
    const mod = await import('./install');
    mod.subscribeInstall(() => {})();
    expect(mod.getInstallState().android).toBe(true);
    expect(mod.getInstallState().pureChrome).toBe(false);
  });
});
