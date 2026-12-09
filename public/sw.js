// Минимальный service worker «Кофейного паспорта». КРИТИЧНО: здесь НЕТ
// кэширования API/Supabase/данных лояльности/тайлов — SW отвечает только на
// same-origin GET-навигации верхнего уровня вне /api/* и /supabase/*; для
// них — network-first с отдачей статичной офлайн-заглушки public/offline.html,
// прекэшенной на install (недоступность заглушки установку SW не ломает).
// Обновления sw.js: браузер проверяет скрипт при каждом заходе; чтобы
// проверка не попадала в HTTP-кэш, nginx должен отдавать для /sw.js
// Cache-Control: no-cache (заголовок сервера не настраиваем здесь — см. PR).
const CACHE = 'cp-shell-v1';
const CACHE_PREFIX = 'cp-shell-';
const OFFLINE_URL = '/offline.html';
// Пути, которые даже в виде навигации не должны получать HTML-заглушку
// (POST-формы сюда тоже не попадают: обрабатываем только GET).
const PASSTHROUGH = /^\/(api|supabase)(\/|$)/;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // Заглушка может временно отдавать ошибку — не проваливаем установку
      // всего SW из-за этого (без заглушки просто не будет офлайн-фолбэка).
      .then((cache) => cache.addAll([OFFLINE_URL]).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  // Подчистка только СВОИХ версий shell-кэша — чужие кэши источина не трогаем.
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Всё, кроме GET-навигаций (API-вызовы, Supabase, картинки, тайлы, шрифты,
  // POST-формы), идёт мимо SW. Навигации только своего origin и не в /api/*
  // или /supabase/* (иначе при сетевой ошибке документ получил бы HTML-заглушку).
  if (request.mode !== 'navigate' || request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || PASSTHROUGH.test(url.pathname)) return;
  event.respondWith(
    fetch(request).catch(() =>
      caches.match(OFFLINE_URL).then((cached) => cached || Response.error())
    )
  );
});
