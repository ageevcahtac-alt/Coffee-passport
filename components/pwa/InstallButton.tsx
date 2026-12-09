'use client';

import { useState } from 'react';
import { promptInstall, useInstallState } from '@/lib/pwa/install';
import { InstallModal, type InstallModalVariant } from './InstallModal';

// Постоянная кнопка «Установить приложение» в шапке (рядом с «Купить зерно»).
// Железобетонная точка входа: видна всегда и в любом браузере, кроме случаев,
// когда приложение уже установлено: standalone-режим (display-mode) или
// детект через getInstalledRelatedApps (сайт открыт в браузере вкладкой).
// По тапу:
//  • пойман нативный диалог (Chrome/Edge/Android) — сразу prompt();
//  • иначе — инструкция для своего браузера: iOS — «Поделиться → На экран
//    "Домой"»; чистый Chrome (событие подавлено после прошлого отказа) —
//    строка «Меню браузера ⋮ → Установить приложение»; Android в не-Chrome
//    браузере — intent-кнопка «Открыть в Chrome и установить»; остальные —
//    меню ⋮ → «Добавить на главный экран».
// Второстепенная кнопка: спокойнее магнита-CTA «Купить зерно» (пудровая,
// без перелива). Никаких localStorage-скрытий — кнопка постоянная.
export function InstallButton() {
  const { standalone, ios, installed, pureChrome, android } = useInstallState();
  const [modal, setModal] = useState<InstallModalVariant | null>(null);

  if (standalone || installed) return null;

  const onClick = async () => {
    const outcome = await promptInstall();
    if (outcome) return; // нативный диалог ответил — инструкция не нужна
    setModal(ios ? 'ios' : pureChrome ? 'chrome' : android ? 'android' : 'generic');
  };

  return (
    <>
      <button
        type="button"
        onClick={onClick}
        title="Установить приложение на телефон"
        className="inline-flex shrink-0 items-center gap-1 sm:gap-1.5 rounded-full border border-powder-line
                   bg-powder px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-body font-medium
                   text-bordeaux whitespace-nowrap hover:bg-powder-deep transition-colors"
      >
        {/* Знак приложения: бордо-печать + коралловое зерно (токены @theme) */}
        <svg width="14" height="14" viewBox="0 0 512 512" aria-hidden="true" className="shrink-0">
          <circle cx="256" cy="256" r="210" fill="none" strokeWidth="46" className="stroke-bordeaux" />
          <g transform="rotate(-28 256 256)">
            <ellipse cx="256" cy="256" rx="104" ry="152" className="fill-coral" />
            <path
              d="M 256 122 C 350 165, 162 347, 256 390"
              fill="none"
              strokeWidth="26"
              strokeLinecap="round"
              className="stroke-powder"
            />
          </g>
        </svg>
        <span className="hidden min-[360px]:inline sm:hidden">Установить</span>
        <span className="hidden sm:inline">Установить приложение</span>
      </button>
      {modal && <InstallModal variant={modal} onClose={() => setModal(null)} />}
    </>
  );
}
