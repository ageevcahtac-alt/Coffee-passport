import { expect, test, type Page } from '@playwright/test';
import { PILOT_SHOP_NAME } from './helpers';

// Регрессия П.4 (живой пилот): «карта кофеен → карточка кофейни → назад →
// "Не удалось отобразить карту"». Причина была в react-leaflet-cluster@2:
// условный useEffect внутри фабрики createElement ломал порядок хуков при
// повторном рендере, и unmount падал с "Cannot read properties of undefined
// (reading 'destroy')". Работает на сидах без живого Supabase и без тайлов.

async function expectMapAlive(page: Page) {
  await expect(page.getByText('Не удалось отобразить карту', { exact: true })).toHaveCount(0);
  await expect(page.locator('.leaflet-container')).toBeVisible();
  await expect(page.locator(`.leaflet-marker-icon[title="${PILOT_SHOP_NAME}"]`).first()).toBeAttached();
}

test('карта кофеен не падает после открытия и закрытия карточки кофейни', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/map');
  await expectMapAlive(page);

  const marker = page.locator(`.leaflet-marker-icon[title="${PILOT_SHOP_NAME}"]`).first();
  const dialog = page.getByRole('dialog', { name: /карточка кофейни/ });

  for (let round = 0; round < 3; round += 1) {
    await marker.dispatchEvent('click');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Закрыть' }).click();
    await expect(dialog).toHaveCount(0);
    await expectMapAlive(page);
  }

  // Фильтр города тоже перерендеривает слой маркеров.
  await page.locator('select').selectOption('Всеволожск');
  await page.waitForTimeout(900);
  await expectMapAlive(page);

  expect(pageErrors).toEqual([]);
});

test('карта кофеен переживает клиентский уход на титульную и возврат «Назад»', async ({ page }) => {
  await page.goto('/map');
  await expectMapAlive(page);

  await page.getByRole('link', { name: '← Coffee Passport' }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goBack();
  await expect(page).toHaveURL(/\/map/);
  await expectMapAlive(page);
});
