'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { promptInstall, useInstallState } from '@/lib/pwa/install';

// Баннер «Установить на телефон». Две ветки:
//  • Android/Chrome: нативный диалог доступен (deferred пойман в lib/pwa/install)
//    — показываем свою кнопку, prompt() только из жеста пользователя.
//  • iOS Safari: нативного диалога не существует — показываем инструкцию
//    «Поделиться → На экран "Домой"».
// Не показываем: в standalone (приложение уже установлено), после отказа
// (localStorage), повторно в рамках сессии (sessionStorage). Постоянная точка
// входа — кнопка в Navbar (components/pwa/InstallButton.tsx); баннер остаётся
// мягким напоминанием поверх неё.
const DISMISS_KEY = 'cp-pwa-install-dismissed';
const SESSION_KEY = 'cp-pwa-install-shown';

export function InstallBanner() {
  const { deferred, standalone, ios } = useInstallState();
  const [visible, setVisible] = useState(false);
  // Для отлова перехода deferred: non-null → null (установка запущена из
  // другой точки входа — например, кнопки в Navbar): баннер без своей кнопки
  // больше не имеет смысла и не должен переключаться на чужую инструкцию.
  const hadDeferred = useRef(false);

  useEffect(() => {
    if (deferred) hadDeferred.current = true;
    else if (hadDeferred.current) {
      hadDeferred.current = false;
      if (visible) {
        setVisible(false);
        window.sessionStorage.setItem(SESSION_KEY, '1');
      }
    }
  }, [deferred, visible]);

  useEffect(() => {
    if (standalone) return;
    if (window.localStorage.getItem(DISMISS_KEY) === '1') return;
    if (window.sessionStorage.getItem(SESSION_KEY) === '1') return;

    // Показываем, как только поймали нативный диалог (Chrome/Edge/Android).
    if (deferred) {
      setVisible(true);
      window.sessionStorage.setItem(SESSION_KEY, '1');
      return;
    }

    // iOS/iPadOS: события не будет никогда — показываем инструкцию после паузы,
    // чтобы гость сначала увидел сам паспорт (не на первом экране визита).
    if (!ios) return;
    const timer = window.setTimeout(() => {
      // Перед показом ещё раз проверяем отказ: его могли зафиксировать
      // в другой вкладке, пока тут тикал таймер.
      if (window.localStorage.getItem(DISMISS_KEY) === '1') return;
      setVisible(true);
      window.sessionStorage.setItem(SESSION_KEY, '1');
    }, 30_000);
    return () => window.clearTimeout(timer);
  }, [deferred, standalone, ios]);

  const dismiss = () => {
    setVisible(false);
    window.localStorage.setItem(DISMISS_KEY, '1');
  };

  const install = async () => {
    const outcome = await promptInstall();
    // И accepted, и dismissed закрывают баннер: нативный диалог ответил,
    // повторять предложение в этой сессии не нужно.
    if (outcome) dismiss();
  };

  if (!visible) return null;

  return (
    <div className="fixed bottom-3 inset-x-3 sm:inset-x-auto sm:right-4 sm:max-w-sm z-50 rounded-xl border border-surface-line bg-surface shadow-[0_8px_24px_-8px_rgba(114,47,55,0.35)] p-4">
      <div className="flex items-start gap-3">
        <Image src="/icons/icon-192.png" alt="" width={40} height={40} className="rounded-lg shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-bordeaux">Кофейный паспорт</p>
          <p className="text-xs text-bordeaux-dim mt-0.5 leading-snug">
            {deferred
              ? 'Установите на рабочий стол — паспорт будет под рукой, как приложение.'
              : 'Установите на рабочий стол: «Поделиться» → «На экран "Домой"». Паспорт будет под рукой, как приложение.'}
          </p>
          {deferred && (
            <button
              type="button"
              onClick={install}
              className="mt-2.5 inline-flex items-center justify-center rounded-md bg-coral-deep text-surface text-sm font-semibold px-4 py-2 hover:bg-coral-text transition-colors"
            >
              Установить
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Закрыть предложение установки"
          className="text-bordeaux-mute hover:text-bordeaux text-lg leading-none px-1"
        >
          ×
        </button>
      </div>
    </div>
  );
}
