// Генератор PWA-иконок «Кофейный паспорт» из фирменной палитры xocoffee.ru.
// Источник дизайна — SVG-марк (пудровый фон, бордо кольцо-печать, коралловое
// зерно), отрендеренный в PNG через Playwright (зависимость уже есть в репо,
// внешние генераторы не нужны). Запуск: node scripts/generate-pwa-icons.cjs
// Выход: app/apple-icon.png, public/icons/icon-{192,512}.png,
// public/icons/icon-maskable-{192,512}.png, public/icons/favicon-512.png.
const { chromium } = require('@playwright/test');
const path = require('node:path');

// Палитра — единый источник app/globals.css (@theme). НЕ выносить другие цвета.
const POWDER = '#F7EDE8';
const CORAL = '#FF6F61';
const BORDEAUX = '#722F37';

// SVG-марк. contentScale — доля холста, которую занимает знак: 1 для обычных
// иконок (any), 0.78 для maskable (безопасная зона 80% по диагонали) и 0.84
// для apple-touch (iOS сам скругляет углы, тень не нужна).
function iconSvg(size, contentScale) {
  const c = size / 2;
  const r = (size / 2) * contentScale; // радиус вписанного знака
  const ring = r * 0.94; // внешнее кольцо
  const ringW = r * 0.16; // толщина кольца
  const beanRx = r * 0.42;
  const beanRy = r * 0.6;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="${POWDER}"/>
  <circle cx="${c}" cy="${c}" r="${ring - ringW / 2}" fill="none" stroke="${BORDEAUX}" stroke-width="${ringW}"/>
  <g transform="rotate(-28 ${c} ${c})">
    <ellipse cx="${c}" cy="${c}" rx="${beanRx}" ry="${beanRy}" fill="${CORAL}"/>
    <path d="M ${c} ${c - beanRy * 0.88} C ${c + beanRx * 0.9} ${c - beanRy * 0.3}, ${c - beanRx * 0.9} ${c + beanRy * 0.3}, ${c} ${c + beanRy * 0.88}"
          fill="none" stroke="${POWDER}" stroke-width="${r * 0.11}" stroke-linecap="round"/>
  </g>
</svg>`;
}

const TARGETS = [
  { file: path.join('app', 'apple-icon.png'), size: 180, scale: 0.84, opaque: true },
  { file: path.join('public', 'icons', 'icon-192.png'), size: 192, scale: 1.0, opaque: true },
  { file: path.join('public', 'icons', 'icon-512.png'), size: 512, scale: 1.0, opaque: true },
  { file: path.join('public', 'icons', 'icon-maskable-192.png'), size: 192, scale: 0.78, opaque: true },
  { file: path.join('public', 'icons', 'icon-maskable-512.png'), size: 512, scale: 0.78, opaque: true },
];

(async () => {
  const fs = require('node:fs');
  const browser = await chromium.launch();
  for (const t of TARGETS) {
    const page = await browser.newPage({ viewport: { width: t.size, height: t.size } });
    await page.setContent(
      `<!doctype html><html><head><style>html,body{margin:0;padding:0;overflow:hidden}</style></head>` +
        `<body>${iconSvg(t.size, t.scale)}</body></html>`
    );
    fs.mkdirSync(path.dirname(t.file), { recursive: true });
    await page.screenshot({ path: t.file, omitBackground: !t.opaque });
    console.log(`${t.file} ${t.size}x${t.size}`);
    await page.close();
  }
  // favicon SVG — векторная версия того же знака (app/icon.svg читает Next).
  fs.writeFileSync(
    path.join('app', 'icon.svg'),
    iconSvg(512, 1.0).replace('width="512" height="512"', 'width="512" height="512"')
  );
  console.log('app/icon.svg (vector)');
  await browser.close();
})();
