import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { safeNextPath } from '@/lib/auth/safeRedirect';
import { TEMPORARY_PASSWORD_EXPIRED_MESSAGE, temporaryPasswordState } from '@/lib/auth/temporaryPassword';
import { signOut } from '@/app/auth/actions';
import { PasswordInput } from '@/components/shared/PasswordInput';
import { changeTemporaryPassword } from './actions';

export const dynamic = 'force-dynamic';

const fieldClasses = 'mt-1 w-full rounded-md border border-powder-line px-3 py-2';

// Landing for requireStaffRole.ts when the account still has the temporary
// password the cafe set for it.
export default async function ChangePasswordPage({
  searchParams,
}: {
  searchParams: { next?: string; error?: string };
}) {
  const next = safeNextPath(searchParams.next ?? '/');
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/auth/login?next=${encodeURIComponent(next)}`);
  const temporary = temporaryPasswordState(user);
  if (temporary === 'none') redirect(next);

  if (temporary === 'expired') {
    return (
      <main className="min-h-dvh flex items-center justify-center bg-powder px-6">
        <div className="w-full max-w-sm rounded-md border border-powder-line bg-surface p-6">
          <p className="text-xs uppercase tracking-widest text-bordeaux-dim">Coffee Passport</p>
          <h1 className="mt-3 mb-4 font-display text-3xl text-bordeaux">Пароль истёк</h1>
          <p role="alert" className="mb-5 text-sm text-turquoise-deep">{TEMPORARY_PASSWORD_EXPIRED_MESSAGE}</p>
          <form action={signOut}>
            <button type="submit" className="rounded-md bg-bordeaux px-5 py-3 text-sm font-medium text-surface">
              Выйти
            </button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh flex items-center justify-center bg-powder px-6">
      <div className="w-full max-w-sm rounded-md border border-powder-line bg-surface p-6">
        <p className="text-xs uppercase tracking-widest text-bordeaux-dim">Coffee Passport</p>
        <h1 className="mt-3 mb-4 font-display text-3xl text-bordeaux">Задайте свой пароль</h1>
        <p className="mb-5 text-sm text-bordeaux-dim">
          Кофейня выдала вам временный пароль. Придумайте свой — после этого откроется кабинет.
        </p>
        {searchParams.error && (
          <p role="alert" className="mb-4 text-sm text-turquoise-deep">
            {searchParams.error}
          </p>
        )}
        <form action={changeTemporaryPassword} className="flex flex-col gap-4">
          <input type="hidden" name="next" value={next} />
          <div className="text-sm text-bordeaux">
            <label htmlFor="new-password" className="block">Новый пароль</label>
            <PasswordInput id="new-password" name="password" autoComplete="new-password"
              minLength={12} maxLength={128} required className={fieldClasses} />
          </div>
          <div className="text-sm text-bordeaux">
            <label htmlFor="new-password-confirmation" className="block">Повторите пароль</label>
            <PasswordInput id="new-password-confirmation" name="confirmation" autoComplete="new-password"
              minLength={12} maxLength={128} required className={fieldClasses} />
          </div>
          <button type="submit" className="rounded-md bg-bordeaux px-4 py-3 text-surface">
            Сохранить и войти
          </button>
        </form>
      </div>
    </main>
  );
}
