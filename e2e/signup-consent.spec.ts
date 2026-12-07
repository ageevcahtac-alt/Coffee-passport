import { expect, test, type Page } from '@playwright/test';

// Сценарий (f): регистрация с согласиями (152-ФЗ). Обязательная галочка на
// обработку ПДн блокирует сабмит (кнопка disabled; обход Enter'ом обрезается
// в onSubmit — серверный action не вызывается, запроса к /auth/login нет).
// Галочка уведомлений опциональна. Второй тест регистрирует реального
// пользователя против живого Supabase (письмо-подтверждение реально уходит,
// как в auth-smtp smoke — deploy/timeweb/auth-smtp.py): metadata consent_*
// проверяется сервис-ролью скриптом из отчёта, тестовый аккаунт удаляется там.
// Email уникален на каждый прогон, чтобы повторные запуски не спотыкались
// об «пользователь уже зарегистрирован».

const SIGNUP_URL = '/auth/login?mode=signup';
const SUBMIT = 'Создать аккаунт энтузиаста';

async function openSignup(page: Page): Promise<void> {
  await page.goto(SIGNUP_URL);
  await expect(page.getByRole('checkbox', { name: /обработки персональных данных/ })).toBeVisible();
}

test('без обязательной галочки: кнопка disabled, Enter не вызывает серверный action', async ({ page }) => {
  await openSignup(page);

  const submit = page.getByRole('button', { name: SUBMIT });
  await expect(submit).toBeDisabled();

  await page.locator('#enthusiast-email').fill(`consent-e2e-${Date.now()}@example.com`);
  await page.locator('#enthusiast-password').fill('e2e-consent-password');

  // Обход через клавиатуру: Enter в поле пароля должен быть перехвачен
  // onSubmit до отправки формы. Server action — это POST на /auth/login.
  let actionPosts = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/auth/login')) actionPosts += 1;
  });
  await page.locator('#enthusiast-password').press('Enter');

  await expect(page.locator('#enthusiast-consent-pd-error')).toHaveText(
    'Подтвердите согласие на обработку персональных данных'
  );
  await page.waitForTimeout(500);
  expect(actionPosts).toBe(0);
  await expect(page).toHaveURL(/mode=signup/);
});

test('с обязательной галочкой регистрация проходит и ведёт в /loyalty', async ({ page }) => {
  // Локально серверный рендер с живой сессией может занимать ~20с
  // (сетевой контур машины разработчика) — в CI быстро. Лимиты щедрые.
  test.setTimeout(120_000);
  await openSignup(page);

  await page.getByRole('checkbox', { name: /обработки персональных данных/ }).check();
  await expect(page.getByRole('button', { name: SUBMIT })).toBeEnabled();

  await page.locator('#enthusiast-email').fill(`consent-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`);
  await page.locator('#enthusiast-password').fill('e2e-consent-password');
  // Уведомления по умолчанию выключены — проверяем дефолт формы как есть.
  await page.getByRole('button', { name: SUBMIT }).click();

  // Дефолтный лендинг формы регистрации (app/auth/actions.ts): '/' или
  // '/journey' → '/loyalty'. Подтверждение email может быть включено —
  // редирект происходит в любом случае.
  await expect(page).toHaveURL(/\/loyalty/, { timeout: 90_000 });
});
