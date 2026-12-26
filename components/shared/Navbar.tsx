'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { signOut } from '@/app/auth/actions';
import { navItemsFor, type NavItem } from '@/lib/auth/cabinet';
import type { ProfileRole } from '@/lib/types/database';
import { EnthusiastFeedbackWidget } from './EnthusiastFeedbackWidget';
import { NotificationBell, NotificationCenterPanel } from './NotificationCenter';
import { InstallButton } from '@/components/pwa/InstallButton';
import { useInstallState } from '@/lib/pwa/install';

// Пункты меню — из navItemsFor (lib/auth/cabinet.ts): гость видит только общее,
// вошедший — пункты своей роли и «Выйти». Состояние входа — только серверная
// сессия (app/(site)/layout.tsx), не данные гостя в браузере.
export function Navbar({ session }: { session: { role: ProfileRole } | null }) {
  const [menuOpen, setMenuOpen] = useState(false);
  // standalone — чтобы второй мобильный ряд не оставлял пустой отступ,
  // когда кнопка установки не рендерится (приложение уже установлено).
  const { standalone, installed } = useInstallState();
  // Скрытие точек входа установки после гидратации — через visibility-
  // плейсхолдеры (см. ряд ниже и InstallButton), чтобы высота шапки не
  // менялась после первого кадра (CLS, пакет №4).
  const hideInstallRow = standalone || installed;
  // GAP 1 (docs/reports/IDENTITY_SESSION_CONTINUITY_IMPLEMENTATION.md) — "Log in" is
  // reachable from every (site) page, including the Public Passport, but
  // used to always drop the guest's return context (no `next`). A guest
  // signing up from /passport/[lotId] now lands back on that exact Lot's
  // Passport instead of always /journey.
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const currentPath = `${pathname}${search ? `?${search}` : ''}`;
  const items = navItemsFor(session, currentPath);

  // Гамбургер-меню (пакет №4): на виду в шапке остаются только логотип и
  // чипса «Купить зерно домой»; вся навигация — Карта кофеен, Топовые
  // рецепты, Journey / кабинет роли, Обратная связь, Выйти — живёт в
  // выпадашке ☰ (десктоп и мобила — одно меню). Закрытие: клик вне меню
  // (прозрачный бэкдроп), повторный клик по ☰, Esc, переход по пункту.
  useEffect(() => {
    if (!menuOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const links = items.filter((item) => item.kind !== 'signOut');
  const signOutItem = items.find((item) => item.kind === 'signOut');

  return (
    // Липкая шапка (пакет №3): sticky — при скролле остаётся наверху с
    // непрозрачным фоном, границей и тенью; z-40 — НИЖЕ модалок/дроуера/
    // панели уведомлений (z-50), чтобы не перекрывать их. Выпадашка меню
    // рендерится ВНУТРИ шапки — её z-index считается внутри контекста
    // шапки, поэтому меню не перекроет модалки z-50 поверх неё. Leaflet-
    // панели карты (z до 1000) держим внутри .leaflet-container через
    // z-index: 0 в globals.css — иначе тайлы/маркеры рисовались бы поверх
    // шапки. На мобиле — компактная высота (py-2.5), чипса «Купить зерно
    // Мобильная шапка (<md) — ДВА ряда: ряд 1 — логотип | «Купить зерно» |
    // колокольчик | ☰ (как до PWA-кнопки), ряд 2 — чип «Установить» под
    // логотипом, по левому краю (решение владельца: не наезжать на ☰ на
    // узких вьюпортах вместо пиксельной подгонки впритык). Десктоп (≥md) —
    // один ряд, кнопка установки в ряду после чипса, без изменений.
    // Высота выросла — осознанно; scroll-padding-top в globals.css
    // синхронизирован под двухрядную высоту.
    <header className="sticky top-0 z-40 bg-surface px-3 sm:px-6 py-2.5 md:py-4
                       border-b border-powder-line shadow-[0_1px_4px_rgba(110,95,84,0.08)]">
      {/* Ряд 1: min-gap между кластерами задан структурно (gap-4), а не
          подгонкой — justify-between добавляет свободное место сверх него. */}
      <div className="flex items-center justify-between gap-4 md:gap-3">
        <div className="flex items-center gap-4 md:gap-3 min-w-0">
          <Link
            href="/"
            title="На главную"
            className="inline-flex items-center min-h-11 text-xs sm:text-sm uppercase tracking-widest2
                       text-ink-dim font-body shrink-0 leading-[1.35] hover:text-ink transition-colors"
          >
            Coffee
            <br />
            Passport
          </Link>
          {/* Магнит в магазин обжарщика — на всех страницах, для гостя и
              вошедшего. target=_blank + rel=noopener: уходит со своего домена
              наружу, текущую вкладку не трогает. Перелив — CSS (.shop-chip),
              prefers-reduced-motion глушится глобальным правилом. */}
          <a
            href="https://xocoffee.ru"
            target="_blank"
            rel="noopener noreferrer"
            className="shop-chip inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 min-h-11
                       text-xs sm:text-sm font-body font-medium text-surface whitespace-nowrap"
          >
            🛍 Купить зерно домой
          </a>
          {/* Постоянная точка входа установки PWA — в ряду только на десктопе
              (на мобильном живёт во втором ряду ниже). Обёртка-visibility,
              как во втором ряду: место кнопки сохраняется, чтобы шапка не
              меняла высоту после гидратации (CLS, пакет №4); min-w — ширину
              слота (кнопка ~250px на md+), иначе после installed=true обёртка
              сжималась бы по горизонтали (codex r1, finding 4). */}
          <div className={`hidden md:block min-h-11 min-w-[250px] ${hideInstallRow ? 'invisible' : ''}`}>
            <InstallButton />
          </div>
        </div>

        {/* Правая часть ряда 1. На мобильном (<md) колокольчик живёт во
            втором ряду: ряд 1 = логотип | чип | бургер физически не вмещает
            четыре контрола на 320px без наложений (даже до PWA не вмещал),
            а перенос — структурное решение без подгонки впритык. Десктоп
            (≥md) — как всегда: колокольчик и ☰ в ряду. */}
        <div className="flex items-center gap-2 md:gap-1 shrink-0">
          <div className="hidden md:block">
            <NotificationBell />
          </div>
          {/* relative z-20: когда меню открыто, бэкдроп ниже (fixed inset-0
              z-0) физически перекрывает непозиционированную кнопку и глушит
              её клики — «Закрыть меню» было недоступно (монитор
              verify-session-state). z-20 ставит бургер над бэкдропом и
              панелью (z-10), закрытие по тапу на бургер и по клику мимо
              (бэкдроп) оба работают. */}
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label={menuOpen ? 'Закрыть меню' : 'Открыть меню'}
            aria-haspopup="true"
            aria-controls="site-nav-menu"
            aria-expanded={menuOpen}
            className="relative z-20 flex flex-col justify-center gap-1.5 w-11 h-11 items-center rounded-md
                       hover:bg-powder-deep transition-colors"
          >
            <span className="block w-6 h-0.5 bg-ink" />
            <span className="block w-6 h-0.5 bg-ink" />
            <span className="block w-6 h-0.5 bg-ink" />
          </button>
        </div>
      </div>

      {/* Мобильный второй ряд: чип «Установить» под логотипом, по левому
          краю (решение владельца); у вошедшего сюда же переносится
          колокольчик — справа.
          Стабильная высота (пакет №4, борьба с CLS): серверный снапшот
          useInstallState — всегда standalone=false, поэтому в SSR ряд
          рендерится всегда; если после гидратации (или асинхронного
          getInstalledRelatedApps) выяснится, что приложение установлено,
          содержимое прячем через visibility, а не unmount — иначе шапка
          теряла строку (~52px) и вся вёрстка под ней скачком подпрыгивала.
          Цена — у установивших приложение второй ряд остаётся пустым, но
          шапка держит высоту с первого кадра. */}
      <div className="mt-2 flex md:hidden items-center justify-between gap-4">
        {/* Обёртка держит место кнопки: min-h-11 — даже когда InstallButton
            сам вернул null (installed), высота ряда не схлопывается;
            invisible не ловит клики и не трогает поток, в отличие от unmount. */}
        <div className={`min-h-11 ${hideInstallRow ? 'invisible' : ''}`}>
          <InstallButton />
        </div>
        {/* ml-auto: когда в ряду один только колокольник (standalone у
            вошедшего), justify-between не прижимает его вправо. */}
        {session && <NotificationBell className="ml-auto" />}
      </div>

      {/* Выпадающее меню — поверх контента страницы, но внутри контекста
          шапки (ниже модалок z-50). Бэкдроп ловит клик вне меню. */}
      {menuOpen && (
        <>
          <div className="fixed inset-0 z-0" aria-hidden="true" onClick={() => setMenuOpen(false)} />
          <div
            id="site-nav-menu"
            role="dialog"
            aria-label="Меню"
            className="absolute right-2 sm:right-4 top-full mt-1 z-10 w-72 max-w-[calc(100vw-1rem)]
                       rounded-md border border-powder-line bg-surface py-2
                       shadow-[0_8px_24px_-8px_rgba(110,95,84,0.16)] reveal-fade"
          >
            <nav className="flex flex-col text-base text-ink" aria-label="Навигация по сайту">
              {links.map((item) => (
                <NavEntry
                  key={item.label}
                  item={item}
                  onNavigate={() => setMenuOpen(false)}
                  className="flex items-center min-h-11 px-4 py-2.5 hover:bg-powder-deep hover:text-ink transition-colors"
                />
              ))}
              {/* Обратная связь — перед «Выйти», как в прежней шапке. */}
              <div className="px-2 hover:bg-powder-deep transition-colors">
                <EnthusiastFeedbackWidget />
              </div>
              {signOutItem && (
                <NavEntry
                  item={signOutItem}
                  className="flex items-center w-full min-h-11 px-4 py-2.5 text-left hover:bg-powder-deep hover:text-ink transition-colors"
                />
              )}
            </nav>
          </div>
        </>
      )}

      <NotificationCenterPanel />
    </header>
  );
}

function NavEntry({ item, className, onNavigate }: { item: NavItem; className: string; onNavigate?: () => void }) {
  if (item.kind === 'signOut') {
    return (
      <form action={signOut}>
        <button type="submit" className={className}>
          {item.label}
        </button>
      </form>
    );
  }
  return (
    <Link href={item.href} onClick={onNavigate} className={className}>
      {item.label}
    </Link>
  );
}
