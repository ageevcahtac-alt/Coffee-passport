// Чистые UA-хелперы для развилок установки PWA. Отдельный модуль без
// зависимости от window — тестируется на строках UA в node-окружении.
//
// Важно: «Chrome» есть в UA у Яндекса, Samsung Internet, Edge и Opera
// (все — на движке Chromium). Поэтому сначала отсекаем клонов по явным
// маркерам, и только потом считаем браузер чистым Chrome/Chromium —
// иначе Яндексу показали бы инструкцию «мы уже в Chrome».

// Клоны Chromium с собственным интерфейсом установки: Яндекс (YaBrowser,
// YaApp), Samsung Internet, Edge (Edg/EdgA/EdgiOS), Opera (OPR).
const CHROMIUM_CLONES = /YaBrowser|YaApp|SamsungBrowser|Edg|OPR/i;

export function isPureChrome(userAgent: string): boolean {
  if (CHROMIUM_CLONES.test(userAgent)) return false;
  // Chromium-семейство: Chrome/ Chromium/ (CriOS — Chrome на iOS, но там
  // ветку ios выбирает раньше платформа, так что ложного срабатывания нет).
  return /Chrome\/|Chromium\/|CriOS\//.test(userAgent);
}

export function isAndroid(userAgent: string): boolean {
  return /android/i.test(userAgent);
}

// Android intent: открывает паспорт в Chrome, где установка — в один тап.
// action=VIEW + package: целевой браузер именно Chrome; S.browser_fallback_url —
// если Chrome не установлен, intent откроет сам сайт в текущем браузере.
// Строка фиксирована решением владельца — формат проверен unit-тестом.
export const CHROME_INSTALL_INTENT_URL =
  'intent://coffeepassport.ru/#Intent;scheme=https;action=android.intent.action.VIEW;' +
  'package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fcoffeepassport.ru;end';
