'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';

// Баннер «Установить на телефон». Две ветки:
//  • Android/Chrome: ловим beforeinstallprompt, показываем свою кнопку —
//    prompt() можно вызвать только из жеста пользователя.
//  • iOS Safari: beforeinstallprompt не существует — показываем инструкцию
//    «Поделиться → На экран "Домой"».
// Не показываем: в standalone (приложение уже установлено), после отказа
// (localStorage), повторно в рамках сессии (sessionStorage), до полной
// гидрации (прерванная гидрация красит вспышку на первом экране).
const DISMISS_KEY = 'cp-pwa-install-dismissed';
const SESSION_KEY = 'cp-pwa-install-shown';

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

export function InstallBanner() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) return;
    if (window.localStorage.getItem(DISMISS_KEY) === '1') return;
    if (window.sessionStorage.getItem(SESSION_KEY) === '1') return;

    // iOS/iPadOS: события не будет никогда — показываем инструкцию после паузы,
    // чтобы гость сначала увидел сам паспорт (не на первом экране визита).
    const ios =
      /iphone|ipad|ipod/i.test(window.navigator.userAgent) ||
      (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
    setIsIos(ios);

    const onPrompt = (event: Event) => {
      // Повторное событие после отказа баннер не воскрешает: отказ помним
      // в localStorage, а установленное приложение отсекается standalone-гардом.
      if (window.localStorage.getItem(DISMISS_KEY) === '1') return;
      event.preventDefault(); // скрываем нативный мини-инфобар, показываем свой
      setDeferred(event as BeforeInstallPromptEvent);
      setVisible(true);
      window.sessionStorage.setItem(SESSION_KEY, '1');
    };
    window.addEventListener('beforeinstallprompt', onPrompt);

    // iOS: события не будет никогда — показываем инструкцию после паузы,
    // чтобы гость сначала увидел сам паспорт (не на первом экране визита).
    let timer: number | undefined;
    if (ios) {
      timer = window.setTimeout(() => {
        // Перед показом ещё раз проверяем отказ: его могли зафиксировать
        // в другой вкладке, пока тут тикал таймер.
        if (window.localStorage.getItem(DISMISS_KEY) === '1') return;
        setVisible(true);
        window.sessionStorage.setItem(SESSION_KEY, '1');
      }, 30_000);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  const dismiss = () => {
    setVisible(false);
    window.localStorage.setItem(DISMISS_KEY, '1');
  };

  const install = async () => {
    if (deferred) {
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      setDeferred(null);
      if (outcome === 'accepted') {
        dismiss();
      } else {
        // Отклонили нативный диалог — считаем отказом по баннеру тоже.
        dismiss();
      }
    }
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
