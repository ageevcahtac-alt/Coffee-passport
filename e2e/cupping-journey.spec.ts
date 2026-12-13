import { expect, test, type Page } from '@playwright/test';

// П.3 живого прогона (feat/cupping-journey-fixes): гость прошёл слепую
// дегустацию лота «Лаос Болавен», созданного обжарщиком (non-seed, живёт
// только в Supabase). Симптомы владельца: после обычного обновления страницы
// дегустация «улетала» из путешествия, а паспорт лота предлагал пройти
// дегустацию заново. Механизм не зависит от авторизации (гейт требует
// ручного выбора кофейни, а записи на карте/history дропаются, пока
// syncLotsFromSupabase не вернёт метаданные лота), поэтому сценарий честно
// воспроизводится на анонимном устройстве: anon-id и запись сидят в
// localStorage (то состояние, в котором app оказывается сразу после
// сохранения дегустации), а Supabase REST перехватывается page.route — тот
// же приём, что в pre-pilot-ux.spec.ts. Лот в localStorage НЕ сидим: он
// «канонический» и приезжает только из мока Supabase.

const ANON_ID = 'e2e-anon-laos';
const LOT_ID = 'LOT-E2E-LAO-001';
const LOT_NAME = 'Лаос Болавен';

// Та же форма, что пишет lib/journey/store.ts в localStorage (TastingRecord
// целиком — normalizeRecord подстрахует отсутствующие поля, но держим JSON
// самодостаточным).
const TASTING_RECORD = {
  id: 'e2e-tasting-laos-1',
  userId: ANON_ID,
  lotId: LOT_ID,
  roasterId: 'roaster-xo',
  coffeeShopId: 'shop-xo-vsevolozhsk',
  brewingMethod: 'v60',
  rating: 4,
  sensoryTags: [],
  subDescriptors: {},
  bodyTexture: null,
  defects: [],
  liked: 'Чистая чашка',
  disliked: '',
  note: 'Прогон e2e: дегустация лота, которого нет в сидах',
  baristaId: 'unspecified',
  baristaRating: 0,
  baristaNote: '',
  guestFlavorProfile: { acidity: 4, sweetness: 3, body: 3, bitterness: 2 },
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
  createdAt: '2026-12-12T10:00:00.000Z',
  referenceTasteProfileId: null,
  profileSeenBeforeTasting: false,
};

// Каноническая строка лота с вложенными селектами — ровно то, что
// syncLotsFromSupabase запрашивает у PostgREST и что rowToLot маппит
// (roasters/reference_taste_profiles/green_lots→coffees).
const LOT_ROW = {
  id: '11111111-2222-4333-8444-555555555555',
  public_id: LOT_ID,
  name: LOT_NAME,
  status: 'active',
  green_lot_id: '22222222-3333-4444-8555-666666666666',
  q_grade: 84.5,
  roast_profile_label: 'Filter Light',
  roast_type: 'filter',
  descriptors: ['Цветы', 'Тропики'],
  in_roaster_catalog: true,
  roasters: { slug: 'roaster-xo' },
  reference_taste_profiles: [
    { status: 'active', acidity: 4, sweetness: 3, body: 2, bitterness: 1 },
  ],
  green_lots: {
    coffees: {
      country: 'Laos',
      region: 'Болавен',
      farm: 'Плато Болавен',
      producer: 'Кооператив Болавен',
      variety: 'Catimor',
      altitude: '1300',
      processing: 'Washed',
      harvest_year: '2025/2026',
    },
  },
};

// Строка checkins серверная — «сервер помнит дегустацию» (симуляция того,
// что addTastingRecord→insert реально дошёл для залогиненного гостя).
const CHECKIN_ROW = {
  id: TASTING_RECORD.id,
  owner_user_id: ANON_ID,
  lot_id: LOT_ID,
  roaster_id: 'roaster-xo',
  coffee_shop_id: 'shop-xo-vsevolozhsk',
  brewing_method: 'v60',
  rating: 4,
  acidity: 4,
  sweetness: 3,
  body: 3,
  bitterness: 2,
  body_texture: null,
  sensory_tags: [],
  sub_descriptors: {},
  defects: [],
  liked: 'Чистая чашка',
  disliked: '',
  note: TASTING_RECORD.note,
  barista_id: 'unspecified',
  barista_rating: 0,
  barista_note: '',
  drink_category: '',
  drink_type: '',
  custom_drink_name: '',
  milk_base_type: null,
  cow_milk_type: null,
  is_lactose_free: false,
  fat_content_percent: null,
  plant_milk_type: null,
  milk_balance: null,
  coffee_readability: null,
  creaminess: null,
  aftertaste: null,
  is_public: false,
  created_at: TASTING_RECORD.createdAt,
  reference_taste_profile_ref: null,
  profile_seen_before_tasting: false,
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': '*',
};

async function seedJourney(page: Page): Promise<void> {
  await page.addInitScript(
    ({ anonId, record }) => {
      window.localStorage.setItem('coffee-passport:anon-id', anonId);
      // Сидим запись ОДИН раз, до первой навигации: addInitScript отрабатывает
      // и на page.reload(), и если пересиживать запись каждый раз, тест не
      // заметил бы потерю записи самим приложением после refresh.
      if (!window.localStorage.getItem('coffee-passport:e2e-seeded')) {
        window.localStorage.setItem('coffee-passport:e2e-seeded', '1');
        window.localStorage.setItem('coffee-passport:journey', JSON.stringify([record]));
      }
    },
    { anonId: ANON_ID, record: TASTING_RECORD }
  );
}

// Локальный mock-Supabase: каталог лотов и чекины отвечаем сами, прочие
// ресурсы public-схемы (coffee_shops, roasters, recipes, green_lots…) —
// пустым списком, чтобы сценарий не зависел от доступности внешнего
// сервиса и не ходил в настроенный проект. Catch-all зарегистрирован
// ПЕРВЫМ — Playwright проверяет маршруты в обратном порядке регистрации,
// поэтому конкретные lots/checkins хендлеры отрабатывают раньше него.
async function mockSupabase(page: Page, options: { lotsAvailable: boolean }): Promise<void> {
  await page.route('**/rest/v1/**', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 200, headers: CORS, body: '' });
    }
    return route.fulfill({ status: 200, headers: CORS, json: [] });
  });
  await page.route('**/rest/v1/lots**', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 200, headers: CORS, body: '' });
    }
    if (!options.lotsAvailable) {
      return route.fulfill({
        status: 500,
        headers: CORS,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'e2e: lots endpoint unavailable' }),
      });
    }
    return route.fulfill({ status: 200, headers: CORS, json: [LOT_ROW] });
  });
  await page.route('**/rest/v1/checkins**', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 200, headers: CORS, body: '' });
    }
    if (route.request().url().includes('checkins_community_view')) {
      return route.fulfill({ status: 200, headers: CORS, json: [] });
    }
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, headers: CORS, json: [CHECKIN_ROW] });
    }
    return route.fulfill({ status: 201, headers: CORS, json: CHECKIN_ROW });
  });
}

test.describe('П.3 — дегустация non-seed лота переживает обновление страницы', () => {
  test('паспорт лота после refresh: открытое сравнение, а не предложение пройти заново', async ({ page }) => {
    await seedJourney(page);
    await mockSupabase(page, { lotsAvailable: true });

    // Заход в паспорт без ?entry — как по ссылке из «Моё путешествие» (не по QR).
    await page.goto(`/passport/${LOT_ID}`);

    // Открытый вид: своя дегустация и паутина сравнения (П.2 — сразу на виду).
    await expect(page.getByText(LOT_NAME)).toBeVisible();
    await expect(page.getByText('Ваша дегустация', { exact: true })).toBeVisible();
    await expect(page.getByText('Паутина вкуса')).toBeVisible();
    // Не должно быть ни экрана выбора входа, ни замка с предложением пройти каппинг.
    await expect(page.getByRole('button', { name: /Я в кофейне — пройти слепой каппинг/ })).toBeHidden();
    await expect(page.getByText('Где вы пробуете этот лот сегодня?')).toBeHidden();

    await page.reload();

    await expect(page.getByText(LOT_NAME)).toBeVisible();
    await expect(page.getByText('Ваша дегустация', { exact: true })).toBeVisible();
    await expect(page.getByText('Паутина вкуса')).toBeVisible();
    await expect(page.getByRole('button', { name: /Я в кофейне — пройти слепой каппинг/ })).toBeHidden();
    await expect(page.getByText('Где вы пробуете этот лот сегодня?')).toBeHidden();
  });

  test('путешествие после refresh: запись и булавка Лаоса на месте', async ({ page }) => {
    await seedJourney(page);
    await mockSupabase(page, { lotsAvailable: true });

    await page.goto('/journey');
    // П.1: булавка Лаоса (цвет кофейни проверяется в юните карты/скриншотах).
    await expect(page.getByRole('button', { name: /Laos, XO Coffee/ })).toBeVisible();
    // Запись в истории: раскрываем группу обжарщика → лот → название лота.
    await page.getByRole('button', { name: /XO COFFEE Roasting/i }).click();
    await expect(page.getByText(LOT_NAME)).toBeVisible();

    await page.reload();

    await expect(page.getByRole('button', { name: /Laos, XO Coffee/ })).toBeVisible();
    await page.getByRole('button', { name: /XO COFFEE Roasting/i }).click();
    await expect(page.getByText(LOT_NAME)).toBeVisible();
  });

  test('регрессия (b): пока метаданные лота недоступны, запись не исчезает из истории', async ({ page }) => {
    await seedJourney(page);
    await mockSupabase(page, { lotsAvailable: false });
    const consoleErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'warning') consoleErrors.push(message.text());
    });

    await page.goto('/journey');
    // Булавки нельзя — у записи нет страны без лота; но сама запись обязана
    // остаться видимой в истории, а не молча дропаться.
    await page.getByRole('button', { name: /XO COFFEE Roasting/i }).click();
    await expect(page.getByText(LOT_ID)).toBeVisible();
    // И синк не должен молчать об ошибке (ретрай + предупреждение в консоли).
    await expect
      .poll(() => consoleErrors.some((text) => text.includes('[lots]') && text.includes('unavailable')))
      .toBe(true);
  });
});
