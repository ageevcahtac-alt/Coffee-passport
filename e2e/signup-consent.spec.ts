import fs from 'node:fs';
import path from 'node:path';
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

// Живой Supabase для регистрации реального пользователя: локально его даёт
// .env.local (Next подхватывает сам), для прогона против развёрнутого стенда —
// E2E_BASE_URL, явный NEXT_PUBLIC_SUPABASE_URL можно задать в .env.e2e.
// В CI нет ничего из этого: webServer собирается на плейсхолдерах
// (playwright.config.ts), signup-серверный action падает с «fetch failed» —
// поэтому тест пропускается, как логин-сценарии без кредов (e2e/helpers.ts).
const HAS_LIVE_SUPABASE =
  Boolean(process.env.E2E_BASE_URL) ||
  Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) ||
  fs.existsSync(path.join(__dirname, '..', '.env.local'));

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

test('с обязательной галочкой регистрация проходит и ведёт в /auth/check-email или /loyalty', async ({ page }) => {
  test.skip(
    !HAS_LIVE_SUPABASE,
    'нет живого Supabase (ни .env.local, ни E2E_BASE_URL/NEXT_PUBLIC_SUPABASE_URL) — регистрация реального пользователя невозможна'
  );
  // Локально серверный рендер с живой сессией может занимать ~20с
  // (сетевой контур машины разработчика) — в CI быстро. Лимиты щедрые.
  test.setTimeout(120_000);
  await openSignup(page);

  await page.getByRole('checkbox', { name: /обработки персональных данных/ }).check();
  await expect(page.getByRole('button', { name: SUBMIT })).toBeEnabled();

  const email = `consent-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.locator('#enthusiast-email').fill(email);
  await page.locator('#enthusiast-password').fill('e2e-consent-password');
  await page.locator('#enthusiast-password-confirmation').fill('e2e-consent-password');
  // Уведомления по умолчанию выключены — проверяем дефолт формы как есть.
  await page.getByRole('button', { name: SUBMIT }).click();

  // Копилка №3 (П.1): при AUTOCONFIRM=false signUp не выдаёт сессию — гость
  // уходит на /auth/check-email?email=…; при autoconfirm (dev) — сразу в /loyalty.
  await page.waitForURL(/\/(auth\/check-email|loyalty)/, { timeout: 90_000 });
  if (new URL(page.url()).pathname === '/auth/check-email') {
    expect(new URL(page.url()).searchParams.get('email')).toBe(email);
    await expect(page.getByRole('heading', { name: 'Проверь почту!' })).toBeVisible();
  } else {
    expect(new URL(page.url()).pathname).toBe('/loyalty');
  }
});
