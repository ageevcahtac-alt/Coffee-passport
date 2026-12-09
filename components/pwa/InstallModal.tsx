'use client';

import Image from 'next/image';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

// Модалка-инструкция по установке. Показываем, когда нативного диалога нет:
//  • 'ios' — iOS/iPadOS: «Поделиться» → «На экран "Домой"»;
//  • 'generic' — прочие браузеры (Яндекс и т.п.): меню (⋮) → «Добавить на
//    главный экран» / «Установить приложение», с советом открыть сайт в
//    Chrome/Safari, если пункта нет.
// Закрытие: крестик, клик по фону, Esc. Палитра — только токены @theme.
// Портал в body: шапка имеет свой stacking context (z-40), без портала
// модалка не поднялась бы выше InstallBanner (z-50). Фокус переводится в
// диалог и удерживается (Tab/Shift+Tab ходят по кругу), при закрытии
// возвращается на вызвавший элемент.
export type InstallModalVariant = 'ios' | 'generic';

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
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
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
