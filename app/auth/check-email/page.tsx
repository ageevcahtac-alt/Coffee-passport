import Link from 'next/link';
import { safeEmailParam } from '@/lib/auth/email';
import { CheckEmailForm } from './CheckEmailForm';

export const metadata = {
  title: 'Проверь почту — Coffee Passport',
};

export default function CheckEmailPage({
  searchParams,
}: {
  searchParams: { email?: string | string[] };
}) {
  const email = safeEmailParam(searchParams.email);

  return (
    <main className="min-h-dvh flex flex-col justify-center px-6 py-12 bg-powder">
      <div className="max-w-sm mx-auto w-full">
        <Link
          href="/"
          className="inline-flex items-center min-h-11 text-xs uppercase tracking-widest2 text-ink-dim font-body
                     hover:text-ink transition-colors"
        >
          ← Coffee Passport
        </Link>
        <div className="mt-3 rounded-md border border-powder-line bg-surface p-6">
          <h1 className="font-display text-3xl text-ink mb-4">Проверь почту!</h1>
          <p className="text-base text-ink-dim break-words mb-6">
            {email
              ? `Мы отправили письмо на ${email}. Перейди по ссылке в письме, чтобы подтвердить регистрацию и войти в свой Кофейный паспорт. Не видишь письмо — загляни в папку "Спам".`
              : 'Мы отправили письмо с ссылкой для подтверждения. Перейди по ссылке в письме, чтобы подтвердить регистрацию и войти в свой Кофейный паспорт. Не видишь письмо — загляни в папку "Спам".'}
          </p>
          <CheckEmailForm email={email} />
        </div>
      </div>
    </main>
  );
}
