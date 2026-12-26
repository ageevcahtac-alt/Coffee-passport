import Link from 'next/link';
import { BecomePartnerSection } from '@/components/site/BecomePartnerSection';
import { EnthusiastAuthForm } from '@/components/site/EnthusiastAuthForm';
import { FourPhilosophies } from '@/components/site/FourPhilosophies';
import { cabinetPathFor, isStaffRole } from '@/lib/auth/cabinet';
import { getSiteSession } from '@/lib/auth/siteSession';
import { WELCOME_BEANS } from '@/lib/types/loyalty';

// Что гость получает сразу — короткие чипсы ценности под кнопками первого
// экрана (пакет №4): текст совпадает с механикой лояльности (1 зерно = 1 ₽,
// потолок оплаты зёрнами 50%, дегустационный паспорт вкусов).
const VALUE_CHIPS = [
  'Зёрна с каждой покупки',
  '1 зерно = 1 ₽',
  'До 50% чека зёрнами',
  'Вкусы — в дегустационном паспорте',
] as const;

export default async function LandingPage({
  searchParams,
}: {
  searchParams: { error?: string };
}) {
  // С сессией формы входа, регистрации и партнёрская не нужны — вместо них
  // переход в кабинет своей роли (lib/auth/cabinet.ts).
  const session = await getSiteSession();

  return (
    <main className="min-h-dvh flex flex-col bg-powder">
      {/* Первый экран для нового гостя (живой пилот, пакет №4): гости заходят
          с iPhone по QR с тейбл-тента и не ищут кнопки — обе, регистрация и
          вход, лежат тут же, до скролла. CTA-зона стоит до hero-блока
          «Четыре философии», который занимает весь вьюпорт, и его пиксельную
          композицию не трогает. */}
      {!session && (
        <section className="px-6 pt-4 pb-0 sm:pt-5">
          <div className="max-w-4xl mx-auto flex flex-col items-center gap-3 text-center">
            <p className="text-base text-ink-dim">
              Карта лояльности, зёрна и дневник вкуса — в личном кабинете.
            </p>
            <div className="flex w-full sm:w-auto flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <Link
                href="/auth/login?mode=signup"
                className="inline-flex items-center justify-center min-h-11 rounded-md bg-coral-cta px-8 py-3.5
                           font-body text-base font-medium text-surface transition-colors hover:bg-coral-cta-hover"
              >
                Зарегистрироваться
              </Link>
              <Link
                href="/auth/login"
                className="inline-flex items-center justify-center min-h-11 rounded-md border border-coral-cta px-8 py-3.5
                           font-body text-base font-medium text-ink transition-colors hover:bg-coral-light"
              >
                Войти
              </Link>
            </div>
            {/* min-h-10: высота подсказки фиксируется под два ряда — без неё
                font-swap (фолбэк шире Inter) переносил текст на третью строку
                и сдвигал всё под собой на 20px (CLS, пакет №4). 300 зёрен —
                за первую покупку (loyalty_consume, 0056), а не за регистрацию:
                текст подсказки не обещает несуществующего мгновенного бонуса. */}
            <p className="text-sm text-ink-dim max-w-md min-h-10 flex items-end justify-center">
              Отсканировали QR-код в кофейне? Зарегистрируйтесь — с первой покупки начислим{' '}
              {WELCOME_BEANS} приветственных зёрен.
            </p>
            <ul className="grid grid-cols-2 sm:flex sm:flex-wrap justify-center gap-2 w-full sm:w-auto mt-1">
              {VALUE_CHIPS.map((chip) => (
                <li
                  key={chip}
                  className="rounded-full bg-lemon px-3.5 py-2 text-xs sm:text-sm font-medium text-lemon-ink"
                >
                  {chip}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
      {/* Вошедшему — прежний одиночный CTA на первом экране. */}
      {session && (
        <section className="px-6 pt-5 pb-0 sm:pt-6 sm:pb-2">
          <div className="max-w-4xl mx-auto flex flex-col items-center gap-3 text-center">
            <p className="text-base text-ink-dim">
              Карта лояльности, зёрна и дневник вкуса — в личном кабинете.
            </p>
            <Link
              href={
                isStaffRole(session.role)
                  ? cabinetPathFor(session.role)
                  : '/loyalty'
              }
              className="inline-flex items-center justify-center min-h-11 rounded-md bg-coral-cta px-8 py-3.5
                         font-body text-base font-medium text-surface transition-colors hover:bg-coral-cta-hover"
            >
              {isStaffRole(session.role)
                ? 'Перейти в кабинет'
                : 'Перейти в мой паспорт'}
            </Link>
          </div>
        </section>
      )}

      <FourPhilosophies />

      <section className="flex-1 px-6 pt-12 pb-16 max-w-4xl mx-auto w-full">
        {session ? (
          // Блок «Вы вошли как» — подтверждение личности (email). У staff
          // ссылку «Перейти в кабинет» убрали: она дублировала CTA первого
          // экрана и ломала строгий локатор монитора verify-session-state
          // (strict mode violation: 2 элемента). У enthusiast эта ссылка —
          // единственная с именем «Перейти в кабинет» (CTA первого экрана
          // называется «Перейти в мой паспорт» и ведёт в /loyalty), и её
          // ждёт монитор (TEMP_JSON роль enthusiast, cabinet /journey) —
          // поэтому для enthusiast она остаётся (codex r1, finding 1).
          <div className="max-w-sm mx-auto w-full rounded-md border border-powder-line bg-surface p-6 text-center">
            <p className="text-base text-ink-dim">Вы вошли как</p>
            <p className="mt-1 font-body text-base font-medium text-ink break-all">{session.email}</p>
            {!isStaffRole(session.role) && (
              <Link
                href={cabinetPathFor(session.role)}
                className="mt-6 flex items-center justify-center min-h-11 rounded-md bg-coral-cta text-surface
                           font-body text-base font-medium px-6 py-4 hover:bg-coral-cta-hover transition-colors"
              >
                Перейти в кабинет
              </Link>
            )}
          </div>
        ) : (
          <>
            <EnthusiastAuthForm error={searchParams.error} />

            <BecomePartnerSection />
          </>
        )}
      </section>

      <footer className="px-6 pb-8 text-center">
        <p className="text-sm text-ink-mute font-body">Every lot, tasted and remembered.</p>
      </footer>
    </main>
  );
}
