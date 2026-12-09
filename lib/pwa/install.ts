'use client';

// Общее состояние установки PWA для всего приложения: единый слушатель
// beforeinstallprompt (событие срабатывает один раз за жизнь страницы и его
// нельзя «поймать позже» — поэтому слушатель живёт здесь, а не в компонентах),
// флаги standalone/iOS и точка вызова prompt(). Паттерн — как в
// components/shared/NotificationCenter.tsx: useSyncExternalStore + subscribe/
// getSnapshot; состояние инициализируется лениво при первом клиентском доступе.
import { useSyncExternalStore } from 'react';

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export type InstallState = {
  // Нативный диалог доступен (Chrome/Edge/Desktop: событие поймано).
  deferred: BeforeInstallPromptEvent | null;
  // Приложение уже установлено (standalone) — точки входа прячем.
  standalone: boolean;
  // iOS/iPadOS: beforeinstallprompt не существует — только инструкция.
  ios: boolean;
};

let state: InstallState = { deferred: null, standalone: false, ios: false };
// Серверный снапшот: на сервере нет ни событий, ни standalone — стабильный
// объект-константа (useSyncExternalStore требует кешированного значения,
// иначе бесконечные перерисовки).
const SERVER_STATE: InstallState = { deferred: null, standalone: false, ios: false };
let initialized = false;
const listeners = new Set<() => void>();

function setState(patch: Partial<InstallState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function init() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  const ios =
    /iphone|ipad|ipod/i.test(window.navigator.userAgent) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  state = { ...state, standalone, ios };

  // Событие срабатывает один раз за загрузку страницы; если его не поймать
  // сразу — нативный диалог потерян до перезагрузки. preventDefault скрывает
  // нативный мини-инфобар — установку запускаем только по тапу пользователя.
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    setState({ deferred: event as BeforeInstallPromptEvent });
  });
}

export function subscribeInstall(listener: () => void): () => void {
  init();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getInstallState(): InstallState {
  return state;
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribeInstall, getInstallState, () => SERVER_STATE);
}

// Нативная установка. Возвращает outcome либо null, если диалог недоступен
// (тогда вызывающий показывает инструкцию для своего браузера) или уже
// показывается (prompt одноразовый: повторный вызов на том же событии
// браузер отклоняет — поэтому повторные тапы до ответа игнорируем).
let prompting = false;

export async function promptInstall(): Promise<'accepted' | 'dismissed' | null> {
  const { deferred } = getInstallState();
  if (!deferred || prompting) return null;
  prompting = true;
  try {
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    return outcome;
  } catch {
    // Браузер отклонил вызов (диалог уже показывался и т.п.) — событие
    // одноразовое, дальше только инструкция.
    return null;
  } finally {
    prompting = false;
    setState({ deferred: null });
  }
}
