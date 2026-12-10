import type { MetadataRoute } from 'next';

// PWA-манифест «Кофейный паспорт». Next отдаёт его как /manifest.webmanifest
// и сам проставляет <link rel="manifest"> в <head>.
// theme_color = #6E5F54: рамка окна standalone/сплэш под цвет основного текста
// «Палитры v2» (коралл #E4695E оставлен для CTA внутри UI, сплэш-рамка спокойнее).
// start_url '/': middleware ничего не редиректит, лендинг публичный — и гость,
// и вошедший попадают в рабочий экран; авторизованного его кабинет ждёт
// при первом переходе (кабинеты защищены на уровне страниц).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Кофейный паспорт',
    // Решение владельца: подпись иконки на рабочем столе — полное «Кофейный
    // паспорт», не сокращение (на Android/iOS короткое имя обрезалось бы
    // неоднозначно «Паспорт» без контекста кофе).
    short_name: 'Кофейный паспорт',
    description: 'Сканируй кофе. Запоминай, что пьёшь. Собери личный вкус.',
    lang: 'ru',
    dir: 'ltr',
    display: 'standalone',
    orientation: 'portrait',
    start_url: '/',
    scope: '/',
    // Детект «уже установлено» через navigator.getInstalledRelatedApps():
    // Chrome сверяет эту запись с установленными webapp-приложениями — если
    // совпало, beforeinstallprompt не придёт никогда (это норма, не отказ).
    // url — публичный адрес манифеста на проде.
    related_applications: [
      { platform: 'webapp', url: 'https://coffeepassport.ru/manifest.webmanifest' },
    ],
    background_color: '#F7EDE8',
    theme_color: '#6E5F54',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
