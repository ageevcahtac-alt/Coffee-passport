import Link from 'next/link';
import { BecomePartnerSection } from '@/components/site/BecomePartnerSection';
import { EnthusiastAuthForm } from '@/components/site/EnthusiastAuthForm';
import { FourPhilosophies } from '@/components/site/FourPhilosophies';
import { cabinetPathFor, isStaffRole } from '@/lib/auth/cabinet';
import { getSiteSession } from '@/lib/auth/siteSession';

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
      {/* Заметный вход в кабинет на первом экране (живой пилот, П.7): hero-блок
          «Четыре философии» занимает весь первый вьюпорт, поэтому CTA стоит
          до него и не вмешивается в его пиксельную композицию. */}
      <section className="px-6 pt-5 pb-0 sm:pt-6 sm:pb-2">
        <div className="max-w-4xl mx-auto flex flex-col items-center gap-3 text-center">
          <p className="text-base text-ink-dim">
            Карта лояльности, зёрна и дневник вкуса — в личном кабинете.
          </p>
          <Link
            href={
              session
                ? isStaffRole(session.role)
                  ? cabinetPathFor(session.role)
                  : '/loyalty'
                : '/auth/login'
            }
            className="inline-flex items-center justify-center min-h-11 rounded-md bg-coral-cta px-8 py-3.5
                       font-body text-base font-medium text-surface transition-colors hover:bg-coral-cta-hover"
          >
            {session
              ? isStaffRole(session.role)
                ? 'Перейти в кабинет'
                : 'Перейти в мой паспорт'
              : 'Войти в мой паспорт'}
          </Link>
        </div>
      </section>

      <FourPhilosophies />

      <section className="flex-1 px-6 pt-12 pb-16 max-w-4xl mx-auto w-full">
        {session ? (
          <div className="max-w-sm mx-auto w-full rounded-md border border-powder-line bg-surface p-6 text-center">
            <p className="text-base text-ink-dim">Вы вошли как</p>
            <p className="mt-1 font-body text-base font-medium text-ink break-all">{session.email}</p>
            <Link
              href={cabinetPathFor(session.role)}
              className="mt-6 flex items-center justify-center min-h-11 rounded-md bg-coral-cta text-surface
                         font-body text-base font-medium px-6 py-4 hover:bg-coral-cta-hover transition-colors"
            >
              Перейти в кабинет
            </Link>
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
