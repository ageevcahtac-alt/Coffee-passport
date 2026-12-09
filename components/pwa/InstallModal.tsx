'use client';

import Image from 'next/image';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CHROME_INSTALL_INTENT_URL } from '@/lib/pwa/browser';

// Модалка-инструкция по установке. Показываем, когда нативного диалога нет:
//  • 'ios' — iOS/iPadOS: «Поделиться» → «На экран "Домой"»;
//  • 'chrome' — чистый Chrome/Chromium, где beforeinstallprompt не пришёл
//    (подавлено после прошлого отказа — редкость; «уже установлено» отсекается
//    раньше, InstallButton тогда не рендерится): мы уже в Chrome, intent-кнопка
//    бессмысленна — одна короткая строка «Меню браузера ⋮ → Установить…»;
//  • 'android' — Android в НЕ-Chrome браузере (Яндекс и прочие Chromium-клоны):
//    action-модалка — главная кнопка открывает паспорт в Chrome (там установка
//    в один тап), ручная инструкция спрятана в <details>;
//  • 'generic' — остальное без нативного диалога (десктоп Firefox и т.п.):
//    intent на десктопе не работает — только текстовая инструкция.
// Закрытие: крестик, клик по фону, Esc. Палитра — только токены @theme.
// Портал в body: шапка имеет свой stacking context (z-40), без портала
// модалка не поднялась бы выше InstallBanner (z-50). Фокус переводится в
// диалог и удерживается (Tab/Shift+Tab ходят по кругу), при закрытии
// возвращается на вызвавший элемент.
export type InstallModalVariant = 'ios' | 'chrome' | 'android' | 'generic';

export function InstallModal({ variant, onClose }: { variant: InstallModalVariant; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    dialog?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;
      const focusables = dialog.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      // Контейнер диалога (получает фокус при открытии) — не в списке
      // focusable: обрабатываем его отдельно, иначе первый Shift+Tab
      // уводил фокус за пределы модалки.
      if (document.activeElement === dialog) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Как установить приложение"
    >
      <div className="absolute inset-0 bg-bordeaux/40" aria-hidden="true" onClick={onClose} />
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="relative w-full sm:max-w-sm rounded-xl border border-surface-line bg-surface shadow-[0_8px_24px_-8px_rgba(114,47,55,0.35)] p-5 reveal-fade outline-none"
      >
        <div className="flex items-start gap-3">
          <Image src="/icons/icon-192.png" alt="" width={44} height={44} className="rounded-lg shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold text-bordeaux">Установить «Кофейный паспорт»</p>
            <p className="text-xs text-bordeaux-dim mt-0.5">На рабочий стол — как обычное приложение.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="text-bordeaux-mute hover:text-bordeaux text-lg leading-none px-1"
          >
            ×
          </button>
        </div>

        {variant === 'ios' ? (
          <ol className="mt-4 space-y-2.5 text-sm text-bordeaux list-none">
            <li className="flex gap-2.5">
              <span className="shrink-0 w-5 h-5 rounded-full bg-powder-deep text-bordeaux text-xs font-semibold flex items-center justify-center">1</span>
              <span>Нажмите кнопку «Поделиться» в панели Safari (квадрат со стрелкой вверх).</span>
            </li>
            <li className="flex gap-2.5">
              <span className="shrink-0 w-5 h-5 rounded-full bg-powder-deep text-bordeaux text-xs font-semibold flex items-center justify-center">2</span>
              <span>Прокрутите строку действий и выберите «На экран «Домой»».</span>
            </li>
            <li className="flex gap-2.5">
              <span className="shrink-0 w-5 h-5 rounded-full bg-powder-deep text-bordeaux text-xs font-semibold flex items-center justify-center">3</span>
              <span>Нажмите «Добавить» — иконка появится на рабочем столе.</span>
            </li>
          </ol>
        ) : variant === 'chrome' ? (
          <p className="mt-4 text-sm text-bordeaux">
            Меню браузера (<span aria-hidden="true">⋮</span>) → «Установить приложение».
          </p>
        ) : variant === 'android' ? (
          <div className="mt-4 space-y-2.5 text-sm text-bordeaux">
            <a
              href={CHROME_INSTALL_INTENT_URL}
              className="flex items-center justify-center rounded-md bg-coral-deep text-surface text-sm font-semibold px-4 py-2.5 hover:bg-coral-text transition-colors"
            >
              Открыть в Chrome и установить
            </a>
            <p className="text-xs text-bordeaux-dim">Chrome откроет паспорт — там установка в один тап.</p>
            <details className="text-xs text-bordeaux-dim">
              <summary className="cursor-pointer select-none hover:text-bordeaux transition-colors">
                Нет Chrome? Другой способ
              </summary>
              <p className="mt-1.5">
                Откройте меню браузера (<span aria-hidden="true">⋮</span>) и выберите
                «Добавить на главный экран» или «Установить приложение».
              </p>
            </details>
          </div>
        ) : (
          <div className="mt-4 space-y-2.5 text-sm text-bordeaux">
            <p>
              Откройте меню браузера (<span aria-hidden="true">⋮</span>) и выберите
              «Добавить на главный экран» или «Установить приложение».
            </p>
            <p className="text-xs text-bordeaux-dim">
              Нет такого пункта? Откройте coffeepassport.ru в Chrome (Android) или
              Safari (iPhone) — там установка в один тап.
            </p>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
