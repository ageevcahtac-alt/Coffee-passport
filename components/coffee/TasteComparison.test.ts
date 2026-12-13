import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolveComparisonRoasterProfile, TasteComparison } from './TasteComparison';
import type { Lot, RoasterFlavorProfile, TastingRecord } from '@/lib/types/coffee';

// docs/reports/TASTE_INTENT_HISTORICAL_LINK_IMPLEMENTATION.md — covers the read-path
// version-selection rule TasteComparison delegates to, without rendering
// the component itself (no jsdom/react-dom in this project — see
// lib/journey/store.test.ts's own note on the same constraint). `fetchById`
// is always passed explicitly here, so this never touches the real
// getReferenceTasteProfileById/Supabase.

const currentActive: RoasterFlavorProfile = { acidity: 1, sweetness: 1, body: 1, bitterness: 1 };
const historicalVersion: RoasterFlavorProfile = { acidity: 5, sweetness: 5, body: 5, bitterness: 5 };

describe('resolveComparisonRoasterProfile', () => {
  it('F: falls back to the current active profile when the tasting has no linked reference', async () => {
    const result = await resolveComparisonRoasterProfile(
      { referenceTasteProfileId: null },
      currentActive,
      async () => historicalVersion
    );
    expect(result).toBe(currentActive);
  });

  it('falls back the same way when referenceTasteProfileId is simply absent (undefined)', async () => {
    const result = await resolveComparisonRoasterProfile({}, currentActive, async () => historicalVersion);
    expect(result).toBe(currentActive);
  });

  it('C: uses the linked historical version when present, even though it differs from the current active profile', async () => {
    const result = await resolveComparisonRoasterProfile(
      { referenceTasteProfileId: 'taste-v1' },
      currentActive,
      async (id) => {
        expect(id).toBe('taste-v1');
        return historicalVersion;
      }
    );
    expect(result).toBe(historicalVersion);
  });

  it('falls back to the current active profile when the linked version fails to resolve', async () => {
    const result = await resolveComparisonRoasterProfile(
      { referenceTasteProfileId: 'missing-or-deleted' },
      currentActive,
      async () => null
    );
    expect(result).toBe(currentActive);
  });
});

// П.2 живого прогона (feat/cupping-journey-fixes) — owner decision: «паутину
// возвращаем, не прячем». The radar must render as part of the tab's initial
// markup, not inside the «Подробнее о восприятии» toggle; only the numeric
// diff table stays behind that toggle. Static SSR markup can never click the
// toggle, so whatever renders here is exactly what a guest sees without any
// interaction. Same renderToStaticMarkup idiom as UntastedShopLots.test.ts.

const lot: Lot = {
  id: 'LOT-XO-ETH-001',
  roasterId: 'roaster-xo',
  name: 'Ethiopia Guji',
  country: 'Ethiopia',
  region: 'Guji',
  variety: 'Heirloom',
  process: 'Washed',
  cropYear: '2025/2026',
  qGrade: 86,
  roastProfile: 'Pure Roast®',
  roastType: 'filter',
  descriptors: ['Цветы', 'Ягоды'],
  roasterFlavorProfile: { acidity: 4, sweetness: 3, body: 2, bitterness: 1 },
  producer: { farmerName: 'Фермер', farmName: 'Ферма', altitude: '2100', story: '' },
  inRoasterCatalog: true,
};

const tasting = {
  id: 'record-1',
  userId: 'guest-1',
  lotId: lot.id,
  roasterId: lot.roasterId,
  coffeeShopId: 'shop-xo-vsevolozhsk',
  brewingMethod: 'v60',
  rating: 4,
  sensoryTags: [],
  subDescriptors: {},
  bodyTexture: null,
  defects: [],
  liked: '',
  disliked: '',
  note: '',
  baristaId: 'unspecified',
  baristaRating: 0,
  baristaNote: '',
  guestFlavorProfile: { acidity: 5, sweetness: 2, body: 3, bitterness: 1 },
  drinkCategory: '',
  drinkType: '',
  customDrinkName: '',
  milkBaseType: null,
  cowMilkType: null,
  isLactoseFree: false,
  fatContentPercent: null,
  plantMilkType: null,
  milkBalance: null,
  coffeeReadability: null,
  creaminess: null,
  aftertaste: null,
  isPublic: false,
  createdAt: new Date().toISOString(),
  referenceTasteProfileId: null,
  profileSeenBeforeTasting: false,
} as TastingRecord;

describe('TasteComparison — радар на виду (П.2)', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  const html = () => renderToStaticMarkup(React.createElement(TasteComparison, { lot, tasting }));

  it('renders the flavor radar immediately, without expanding anything', () => {
    const markup = html();
    expect(markup).toContain('Радар вкуса: Вы и Обжарщик');
    expect(markup).toContain('Паутина вкуса');
  });

  it('shows both legend entries («Вы» / «Обжарщик») next to the radar', () => {
    const markup = html();
    expect(markup).toContain('Вы');
    expect(markup).toContain('Обжарщик');
  });

  it('keeps the numeric diff table behind the toggle (regression)', () => {
    const markup = html();
    expect(markup).toContain('Подробнее о восприятии');
    expect(markup).not.toContain('Эталон обжарщика');
  });

  it('keeps descriptor chips and comparison texts untouched (regression)', () => {
    const markup = html();
    expect(markup).toContain('Вы почувствовали');
    expect(markup).toContain('Профиль лота (текущий)');
    expect(markup).toContain('Цветы');
    expect(markup).toContain('Ягоды');
    expect(markup).toContain('Насколько понравилась чашка?');
  });
});
