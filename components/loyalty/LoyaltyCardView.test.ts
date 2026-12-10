import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GuestHallCard } from '@/lib/types/loyalty';
import { LoyaltyCardView } from './LoyaltyCardView';

vi.mock('@/lib/data/coffeeShops', () => ({
  getCoffeeShopById: (id: string) =>
    id === 'shop-xo-vsevolozhsk' ? { id, name: 'XO Coffee', city: 'Всеволожск', brandColor: '#722F37' } : undefined,
}));

function makeCard(overrides: Partial<GuestHallCard> = {}): GuestHallCard {
  return {
    shopId: 'shop-xo-vsevolozhsk',
    status: null,
    effectiveRank: {
      id: 'r1',
      shopId: 'shop-xo-vsevolozhsk',
      circuit: 'hall',
      rankName: 'Любитель',
      rankOrder: 1,
      colorHex: '#3A7460',
      beansPercent: 3,
      requiredSpend30d: 1000,
    },
    ordenRank: null,
    isOrden: false,
    ranks: [],
    nextRank: {
      id: 'r2',
      shopId: 'shop-xo-vsevolozhsk',
      circuit: 'hall',
      rankName: 'Дегустатор',
      rankOrder: 2,
      colorHex: '#27706A',
      beansPercent: 4,
      requiredSpend30d: 2000,
    },
    spend30d: 1400,
    beansBalance: 320,
    beansExpireAt: null,
    card: null,
    ...overrides,
  };
}

describe('LoyaltyCardView — flip-карта', () => {
  it('стартовое состояние — лицо карты с нативной кнопкой переворота поверх карты', () => {
    const html = renderToStaticMarkup(createElement(LoyaltyCardView, { card: makeCard() }));
    expect(html).toMatch(/<button type="button"[^>]*aria-expanded="false"[^>]*aria-label="Показать условия лояльности"[^>]*><\/button>/);
    expect(html).toContain('data-flipped="false"');
    expect(html).toContain('Ваш статус');
    expect(html).toContain('Любитель');
    expect(html).toContain('320');
  });

  it('таблица рангов и заголовки не вложены в кнопку (сохраняют семантику для скринридера)', () => {
    const html = renderToStaticMarkup(createElement(LoyaltyCardView, { card: makeCard() }));
    const buttonEnd = html.indexOf('</button>');
    expect(buttonEnd).toBeGreaterThan(0);
    expect(html.indexOf('<table')).toBeGreaterThan(buttonEnd);
    expect(html.indexOf('<h3')).toBeGreaterThan(buttonEnd);
    expect(html).toContain('<th scope="col"');
  });

  it('оборот содержит условия копления/списания и таблицу 7 рангов с утверждённой шкалой', () => {
    const html = renderToStaticMarkup(createElement(LoyaltyCardView, { card: makeCard() }));
    expect(html).toContain('Как копить зёрна');
    expect(html).toContain('Как списать');
    expect(html).toContain('1 зерно = 1 ₽');
    expect(html).toContain('до 50% чека');
    expect(html).toContain('+300 зёрен за первый чек');

    const names = ['Первый глоток', 'Любитель', 'Дегустатор', 'Ценитель', 'Знаток', 'Кофейный энтузиаст', 'Хранитель вкуса'];
    for (const name of names) expect(html).toContain(name);
    const colors = ['#4A7442', '#3A7460', '#27706A', '#1F5F5A', '#BE4136', '#A63E36', '#722F37'];
    for (const color of colors) expect(html).toContain(`background-color:${color}`);
    expect(html).toContain('aria-current="true"');
  });

  it('Палитра v2: кэшбэк и счётчик зёрен — в пудровом лимонном, оборот — в мягкой бирюзе', () => {
    const html = renderToStaticMarkup(createElement(LoyaltyCardView, { card: makeCard(), userId: 'user-1' }));
    expect(html).toContain('bg-lemon text-lemon-ink');
    expect(html).toContain('кэшбэк 3%');
    expect(html).toContain('flip-card-back rounded-md bg-turquoise-soft/80');
    expect(html).not.toContain('text-bordeaux');
  });

  it('если кофейня задала свои ранги в shop_ranks — таблица берёт их, а не фолбэк', () => {
    const custom = makeCard({
      ranks: [
        {
          id: 'custom-1',
          shopId: 'shop-xo-vsevolozhsk',
          circuit: 'hall',
          rankName: 'Свой ранг кофейни',
          rankOrder: 0,
          colorHex: '#27706A',
          beansPercent: 7,
          requiredSpend30d: 500,
        },
      ],
    });
    const html = renderToStaticMarkup(createElement(LoyaltyCardView, { card: custom }));
    expect(html).toContain('Свой ранг кофейни');
    expect(html).not.toContain('Первый глоток');
  });
});
