import { describe, expect, it } from 'vitest';
import { CHROME_INSTALL_INTENT_URL, isAndroid, isPureChrome } from './browser';

// Реальные срезы UA боевых браузеров: развилка модалки установки решается
// по ним, ошибка в детекте = не тот вариант инструкции у живого пользователя.
const UA = {
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  chromeDesktop:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  chromiumDesktop:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chromium/130.0.0.0 Safari/537.36',
  yaBrowserAndroid:
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 YaBrowser/24.10.0.0 Mobile Safari/537.36',
  yaAppAndroid:
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 YaApp_Android/24.10.0.0 Mobile Safari/537.36',
  samsungBrowserAndroid:
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 SamsungBrowser/27.0',
  edgeDesktop:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  operaDesktop:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/117.0.0.0',
  firefoxAndroid:
    'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  firefoxDesktop:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  safariIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
};

describe('isPureChrome', () => {
  it.each([
    ['Chrome/Android', UA.chromeAndroid],
    ['Chrome/Desktop', UA.chromeDesktop],
    ['Chromium/Desktop', UA.chromiumDesktop],
  ])('true: %s', (_name, ua) => {
    expect(isPureChrome(ua)).toBe(true);
  });

  it.each([
    ['YaBrowser/Android', UA.yaBrowserAndroid],
    ['YaApp/Android', UA.yaAppAndroid],
    ['Samsung Internet/Android', UA.samsungBrowserAndroid],
    ['Edge/Desktop', UA.edgeDesktop],
    ['Opera/Desktop', UA.operaDesktop],
    ['Firefox/Android', UA.firefoxAndroid],
    ['Firefox/Desktop', UA.firefoxDesktop],
    ['Safari/iOS', UA.safariIos],
  ])('false: %s', (_name, ua) => {
    expect(isPureChrome(ua)).toBe(false);
  });

  it('Edge на Android (EdgA) тоже не чистый Chrome', () => {
    expect(
      isPureChrome(
        'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0'
      )
    ).toBe(false);
  });
});

describe('CHROME_INSTALL_INTENT_URL', () => {
  it('формат intent зафиксирован решением владельца', () => {
    expect(CHROME_INSTALL_INTENT_URL).toBe(
      'intent://coffeepassport.ru/#Intent;scheme=https;action=android.intent.action.VIEW;' +
        'package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fcoffeepassport.ru;end'
    );
  });

  it('содержит хост, пакет Chrome и URL фолбэка на наш домен', () => {
    expect(CHROME_INSTALL_INTENT_URL).toContain('intent://coffeepassport.ru/');
    expect(CHROME_INSTALL_INTENT_URL).toContain('package=com.android.chrome');
    expect(CHROME_INSTALL_INTENT_URL).toContain(
      'S.browser_fallback_url=https%3A%2F%2Fcoffeepassport.ru'
    );
  });
});

describe('isAndroid', () => {
  it.each([
    ['Chrome/Android', UA.chromeAndroid],
    ['YaBrowser/Android', UA.yaBrowserAndroid],
    ['Samsung Internet/Android', UA.samsungBrowserAndroid],
    ['Firefox/Android', UA.firefoxAndroid],
  ])('true: %s', (_name, ua) => {
    expect(isAndroid(ua)).toBe(true);
  });

  it.each([
    ['Chrome/Desktop', UA.chromeDesktop],
    ['Firefox/Desktop', UA.firefoxDesktop],
    ['Safari/iOS', UA.safariIos],
  ])('false: %s', (_name, ua) => {
    expect(isAndroid(ua)).toBe(false);
  });
});
