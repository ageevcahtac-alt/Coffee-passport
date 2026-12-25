import { describe, expect, it, vi } from 'vitest';

// UI-пакет №4, живой пилот: в гостевой ленте операций сумма чека в рублях
// не показывается — только движение зёрен, дата и кофейня. Строки депозитной
// карты (пополнение/оплата) — про собственный баланс гостя, там суммы
// остаются. Логика начислений/RPC/БД не тронуты: тест смотрит только на
// собранные строки отображения.

interface FixtureTables {
  loyalty_consumptions: Record<string, unknown>[];
  beans_ledger: Record<string, unknown>[];
  deposit_cards: Record<string, unknown>[];
  deposit_card_ledger: Record<string, unknown>[];
}

const tables: FixtureTables = {
  loyalty_consumptions: [
    {
      id: 'c1',
      guest_id: 'g1',
      shop_id: 'shop-1',
      barista_id: null,
      rank_id: null,
      gross_amount: 1200,
      beans_redeemed: 50,
      card_amount: 600,
      cash_amount: 550,
      beans_earned: 12,
      welcome_granted: 300,
      created_at: '2026-12-20T10:00:00Z',
    },
    {
      // Покупка без движения зёрен (оплата картой/наличными при нулевом
      // кэшбэке): в ленте остаются только название, дата и кофейня —
      // пустой detail — валидный случай (codex r2, finding 2).
      id: 'c2',
      guest_id: 'g1',
      shop_id: 'shop-1',
      barista_id: null,
      rank_id: null,
      gross_amount: 300,
      beans_redeemed: 0,
      card_amount: 0,
      cash_amount: 300,
      beans_earned: 0,
      welcome_granted: 0,
      created_at: '2026-12-18T12:00:00Z',
    },
  ],
  beans_ledger: [
    {
      id: 'b1',
      guest_id: 'g1',
      shop_id: 'shop-1',
      delta: -50,
      reason: 'redeem',
      consumption_id: 'c1',
      created_at: '2026-12-20T10:01:00Z',
    },
  ],
  deposit_cards: [{ id: 'card-1', guest_id: 'g1', shop_id: 'shop-1', balance: 400, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-20T10:00:00Z' }],
  deposit_card_ledger: [
    {
      id: 'cl1',
      card_id: 'card-1',
      delta: 1000,
      reason: 'topup',
      consumption_id: null,
      created_at: '2026-12-19T09:00:00Z',
    },
  ],
};

vi.mock('@/lib/supabase/browserClient', () => ({
  getBrowserSupabaseClient: () => ({
    from(table: keyof FixtureTables) {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        gte: () => chain,
        order: () => chain,
        limit: () => chain,
        then(onFulfilled: (value: unknown) => unknown) {
          return Promise.resolve({ data: tables[table] ?? [], error: null }).then(onFulfilled);
        },
      };
      return chain;
    },
  }),
}));

const { fetchGuestHistory } = await import('./loyalty');

describe('fetchGuestHistory — гостевая лента без сумм чеков (пакет №4)', () => {
  it('строка чека: без ₽ и gross, только движение зёрен', async () => {
    const items = await fetchGuestHistory('g1');
    const consumption = items.find((item) => item.kind === 'consumption');
    expect(consumption).toBeDefined();
    expect(consumption!.label).toBe('Покупка');
    expect(consumption!.detail).toContain('+12 зёрен');
    expect(consumption!.detail).toContain('−50 зёрен');
    expect(consumption!.detail).toContain('приветственные +300');
    // Сумма чека и состав оплаты гостю не показываются:
    expect(consumption!.label).not.toContain('₽');
    expect(consumption!.detail).not.toContain('₽');
    expect(consumption!.label + consumption!.detail).not.toContain('1 200');
    expect(consumption!.detail).not.toContain('карта');
    expect(consumption!.detail).not.toContain('наличные');
  });

  it('зёрна и депозитная карта: прежний формат строк', async () => {
    const items = await fetchGuestHistory('g1');
    const beans = items.find((item) => item.kind === 'beans');
    expect(beans?.label).toBe('Списание зёрен');
    // В строках зёрен из журнала минус ASCII (прежнее поведение не тронуто).
    expect(beans?.detail).toBe('-50 зёрен');
    const card = items.find((item) => item.kind === 'card');
    expect(card?.label).toBe('Пополнение карты');
    // Депозит — баланс самого гостя, не чек: сумма в ₽ остаётся.
    // toLocaleString('ru-RU') разбивает тысячи неразрывным пробелом.
    expect(card?.detail).toBe('+1 000 ₽');
  });

  it('покупка без движения зёрен — пустой detail, без ₽', async () => {
    const items = await fetchGuestHistory('g1');
    const empty = items.find((item) => item.kind === 'consumption' && item.id === 'consumption-c2');
    expect(empty).toBeDefined();
    expect(empty!.label).toBe('Покупка');
    expect(empty!.detail).toBe('');
    expect(empty!.label + empty!.detail).not.toContain('₽');
  });

  it('в ленте ₽ есть только у строк депозитной карты', async () => {    const items = await fetchGuestHistory('g1');
    for (const item of items) {
      if (item.kind === 'card') continue;
      expect(item.label + item.detail).not.toContain('₽');
    }
  });
});
