// Минимальный service worker «Кофейного паспорта». КРИТИЧНО: здесь НЕТ
// кэширования API/Supabase/данных лояльности/тайлов — SW не трогает ничего,
// кроме навигаций (mode === 'navigate'). Для них — network-first с отдачей
// статичной офлайн-заглушки public/offline.html, прекэшенной на install.
// Обновления sw.js: браузер проверяет скрипт при каждом заходе; чтобы
// проверка не попадала в HTTP-кэш, nginx должен отдавать для /sw.js
// Cache-Control: no-cache (заголовок сервера не настраиваем здесь — см. PR).
const CACHE = 'cp-shell-v1';
const OFFLINE_URL = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll([OFFLINE_URL]))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  // Подчистка старых версий shell-кэша при обновлении SW.
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Всё, кроме навигаций (API, Supabase, картинки, тайлы, шрифты), идёт мимо SW.
  if (request.mode !== 'navigate') return;
  event.respondWith(
    fetch(request).catch(() =>
      caches.match(OFFLINE_URL).then((cached) => cached || Response.error())
    )
  );
});
