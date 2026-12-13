import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildStarterHallCard } from '@/lib/types/loyalty';
import { LoyaltyCardView } from './LoyaltyCardView';
import { StarterLoyaltyCard, STARTER_PURCHASE_MOTIVATOR } from './StarterLoyaltyCard';

vi.mock('@/lib/data/coffeeShops', () => ({
  getCoffeeShopById: (id: string) =>
    id === 'shop-xo-vsevolozhsk' ? { id, name: 'XO Coffee', city: 'Всеволожск', brandColor: '#FF6F61' } : undefined,
}));
vi.mock('@/lib/data/loyalty', () => ({
  fetchStarterHallCard: vi.fn(() => new Promise(() => {})),
}));

vi.stubGlobal('React', React);

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe('StarterLoyaltyCard — flip-карта до первой покупки', () => {
  it('сразу показывает лицо с 0 зёрен, рангом «Первый глоток», 2% и tap-хинтом', () => {
    const html = renderToStaticMarkup(React.createElement(StarterLoyaltyCard, { userId: 'new-user' }));
    expect(html).toContain('data-flipped="false"');
    expect(html).toContain('Первый глоток');
    expect(html).toContain('кэшбэк 2%');
    expect(html).toContain('Зёрна');
    expect(html).toMatch(/<p class="data-value text-lemon-ink">0<\/p>/);
    expect(html).toContain('До статуса «Любитель» осталось');
    expect(html).toContain('data-testid="loyalty-tap-hint"');
    expect(html).not.toContain('Пока без ранга');
  });

  it('оборот содержит правила и таблицу рангов с текущим «Первый глоток»', () => {
    const html = renderToStaticMarkup(React.createElement(StarterLoyaltyCard, { userId: 'new-user' }));
    expect(html).toContain('Как копить зёрна');
    expect(html).toContain('Как списать');
    expect(html).toContain('+300 зёрен за первый чек');
    expect(html).toContain('Хранитель вкуса');
    expect(html).toContain('aria-current="true"');
  });

  it('под картой показывает мотиватор про 300 приветственных зёрен', () => {
    const html = renderToStaticMarkup(React.createElement(StarterLoyaltyCard, { userId: 'new-user' }));
    expect(html).toContain('Сделай первую покупку — начислим 300 приветственных зёрен и сразу кэшбэк');
    expect(STARTER_PURCHASE_MOTIVATOR).toBe(
      'Сделай первую покупку — начислим 300 приветственных зёрен и сразу кэшбэк'
    );
  });
});

describe('LoyaltyCardView — tap-хинт и обычная карта с балансом', () => {
  it('показывает tap-хинт даже когда loyaltyFlipSeenFlag уже выставлен', () => {
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: (key: string) => (key === 'coffee-passport:loyalty-flip-seen:user-1' ? '1' : null),
        setItem: () => {},
      },
      dispatchEvent: () => true,
    };
    const card = buildStarterHallCard('shop-xo-vsevolozhsk');
    const html = renderToStaticMarkup(React.createElement(LoyaltyCardView, { card, userId: 'user-1' }));
    expect(html).toContain('data-testid="loyalty-tap-hint"');
    expect(html).toContain('Нажми на карту');
  });

  it('карта с начислениями рендерится как раньше, без мотиватора первой покупки', () => {
    const card = {
      ...buildStarterHallCard('shop-xo-vsevolozhsk'),
      effectiveRank: {
        id: 'r2',
        shopId: 'shop-xo-vsevolozhsk',
        circuit: 'hall',
        rankName: 'Любитель',
        rankOrder: 1,
        colorHex: '#A8C3A0',
        beansPercent: 3,
        requiredSpend30d: 1000,
      },
      spend30d: 1400,
      beansBalance: 320,
    };
    const html = renderToStaticMarkup(React.createElement(LoyaltyCardView, { card, userId: 'user-1' }));
    expect(html).toContain('Любитель');
    expect(html).toContain('320');
    expect(html).toContain('кэшбэк 3%');
    expect(html).not.toContain('Сделай первую покупку');
  });
});
