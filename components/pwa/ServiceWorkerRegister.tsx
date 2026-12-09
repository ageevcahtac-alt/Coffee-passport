'use client';

import { useEffect } from 'react';

// Регистрация минимального service worker (public/sw.js, scope '/').
// Только production: в dev SW мешал бы hot-reload, а e2e-прогоны (production-
// сборка на localhost) пропускаем по navigator.webdriver, чтобы SW не вмешивался
// в сетевые сценарии тестов. Регистрация идемпотентна: повторный register с тем
// же scope возвращает существующую регистрацию.
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;
    if (navigator.webdriver) return; // Playwright/e2e — без SW
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Регистрация не критична: приложение полностью работает и без SW.
    });
  }, []);
  return null;
}
