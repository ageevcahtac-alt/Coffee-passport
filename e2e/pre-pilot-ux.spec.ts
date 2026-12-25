import { expect, test } from '@playwright/test';

// Копилка №3 (живой пилот): П.1 (/auth/check-email), П.5 (зоны нажатия),
// П.6 (выход на титульную с /auth/login), П.7 (CTA входа на лендинге).
// Всё работает без живого Supabase: resend перехватывается page.route.

test.describe('/auth/check-email', () => {
  test('с валидным email: текст, повторная отправка, статус и блокировка на 60 секунд', async ({ page }) => {
    await page.clock.install();
    let resendCalls = 0;
    await page.route('**/auth/v1/resend', async (route) => {
      resendCalls += 1;
      const body = route.request().postDataJSON() as { type?: string; email?: string };
      expect(body).toMatchObject({ type: 'signup', email: 'guest@example.test' });
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await page.goto('/auth/check-email?email=guest%40example.test');
    await expect(page.getByRole('heading', { name: 'Проверь почту!' })).toBeVisible();
    await expect(page.getByText(/Мы отправили письмо на guest@example\.test\./)).toBeVisible();
    await expect(page.getByText(/загляни в папку "Спам"\./)).toBeVisible();

    const resend = page.getByRole('button', { name: 'Отправить письмо ещё раз' });
    await expect(resend).toBeEnabled();
    await resend.click();

    await expect(page.getByRole('status')).toHaveText('Отправлено! Проверь почту ещё раз через минуту');
    await expect(resend).toBeDisabled();
    expect(resendCalls).toBe(1);

    await page.clock.runFor(30_000);
    await expect(resend).toBeDisabled();
    await page.clock.runFor(31_000);
    await expect(resend).toBeEnabled();

    await expect(page.getByRole('link', { name: 'Вернуться ко входу' })).toHaveAttribute('href', '/auth/login');
    await expect(page.getByRole('link', { name: '← Coffee Passport' })).toHaveAttribute('href', '/');
  });

  test('при HTTP 429 показывает дружелюбный текст rate-limit и не блокирует кнопку навсегда', async ({ page }) => {
    await page.route('**/auth/v1/resend', async (route) => {
      await route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'over_email_send_rate_limit', message: 'Too many requests' }),
      });
    });

    await page.goto('/auth/check-email?email=guest@example.test');
    const resend = page.getByRole('button', { name: 'Отправить письмо ещё раз' });
    await resend.click();

    await expect(page.locator('main p[role="alert"]')).toHaveText(
      'Слишком много попыток — подожди пару минут и попробуй снова'
    );
    await expect(resend).toBeEnabled();
  });

  test('с мусорным или повторным email рендерится без адреса и без кнопки повторной отправки', async ({ page }) => {
    await page.goto('/auth/check-email?email=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
    await expect(page.getByRole('heading', { name: 'Проверь почту!' })).toBeVisible();
    await expect(page.getByText(/Мы отправили письмо с ссылкой для подтверждения\./)).toBeVisible();
    await expect(page.getByText(/alert\(1\)/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Отправить письмо ещё раз/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Вернуться ко входу' })).toBeVisible();

    await page.goto('/auth/check-email?email=a@example.com&email=b@example.com');
    await expect(page.getByRole('heading', { name: 'Проверь почту!' })).toBeVisible();
    await expect(page.getByText(/Мы отправили письмо с ссылкой для подтверждения\./)).toBeVisible();
    await expect(page.getByText(/a@example\.com/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Отправить письмо ещё раз/ })).toHaveCount(0);
  });
});

test('лендинг: первый экран показывает обе CTA — «Зарегистрироваться» и «Войти»', async ({ page }) => {
  // Пакет №4: прежняя одиночная CTA «Войти в мой паспорт» заменена двумя
  // кнопками — основная «Зарегистрироваться» и вторичная «Войти»; обе
  // обязаны быть видны целиком без скролла (пилот: первое касание с QR).
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const signup = page.getByRole('link', { name: 'Зарегистрироваться' });
  await expect(signup).toBeVisible();
  await expect(signup).toHaveAttribute('href', '/auth/login?mode=signup');
  await expect(signup).toHaveCSS('background-color', 'rgb(228, 105, 94)');

  const login = page.getByRole('link', { name: 'Войти', exact: true });
  await expect(login).toBeVisible();
  await expect(login).toHaveAttribute('href', '/auth/login');

  // Обе кнопки целиком в пределах первого экрана.
  for (const cta of [signup, login]) {
    const box = await cta.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(844);
  }

  // Клик по основной CTA открывает форму сразу в режиме регистрации.
  await signup.click();
  await expect(page).toHaveURL(/\/auth\/login\?mode=signup/);
  await expect(page.getByRole('button', { name: 'Создать аккаунт энтузиаста' })).toBeVisible();
});

test('зоны нажатия шапки, меню и стрелки «← Coffee Passport» не меньше 44px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/auth/login');

  const homeLink = page.getByRole('link', { name: '← Coffee Passport' });
  await expect(homeLink).toBeVisible();
  const homeBox = await homeLink.boundingBox();
  expect(homeBox!.height).toBeGreaterThanOrEqual(44);

  await page.goto('/');
  const burger = page.getByRole('button', { name: 'Открыть меню' });
  const burgerBox = await burger.boundingBox();
  expect(burgerBox!.width).toBeGreaterThanOrEqual(44);
  expect(burgerBox!.height).toBeGreaterThanOrEqual(44);

  await burger.click();
  const loginItem = page.getByRole('dialog', { name: 'Меню' }).getByRole('link', { name: 'Войти', exact: true });
  await expect(loginItem).toBeVisible();
  const itemBox = await loginItem.boundingBox();
  expect(itemBox!.height).toBeGreaterThanOrEqual(44);
  const fontSize = await loginItem.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  expect(fontSize).toBeGreaterThanOrEqual(14);

  await page.goto('/map');
  const mapBack = page.getByRole('link', { name: '← Coffee Passport' });
  await expect(mapBack).toBeVisible();
  const mapBackBox = await mapBack.boundingBox();
  expect(mapBackBox!.height).toBeGreaterThanOrEqual(44);
});
