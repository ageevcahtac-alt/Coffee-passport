import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signInWithPassword, signUpWithPassword } from './actions';
import { CONSENT_PD_REQUIRED_MESSAGE, PRIVACY_POLICY_VERSION } from '@/lib/auth/consent';
import { PASSWORDS_MISMATCH_MESSAGE } from '@/lib/auth/passwordValidation';
import { RATE_LIMIT_MESSAGE } from '@/lib/auth/authError';

const mocks = vi.hoisted(() => ({ auth: vi.fn(), redirect: vi.fn(), revalidate: vi.fn(), profile: vi.fn(), signOut: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: {
  signInWithPassword: mocks.auth, signUp: mocks.auth, signOut: mocks.signOut,
}, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.profile }) }) }) }) }));
const admin = vi.hoisted(() => ({ upserts: [] as unknown[] }));
vi.mock('@/lib/supabase/adminClient', () => ({
  createAdminSupabaseClient: () => ({
    auth: { admin: { getUserById: async () => ({ data: { user: { app_metadata: { must_change_password: false } } }, error: null }) } },
    from: () => {
      const builder = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: async () => ({ data: { id: 'barista-x' }, error: null }),
        upsert: async (row: unknown) => (admin.upserts.push(row), { error: null }),
        update: () => ({ eq: async () => ({ error: null }) }),
      };
      return builder;
    },
  }),
}));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }));

describe('password actions return usable contextual errors', () => {
  beforeEach(() => {
    mocks.auth.mockReset().mockResolvedValue({ error: { message: 'Invalid credentials' } });
    mocks.redirect.mockReset().mockImplementation((path: string) => { throw new Error(path); });
    mocks.revalidate.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());
  for (const [name, action] of [['login', signInWithPassword], ['signup', signUpWithPassword]] as const) {
    // Регистрация требует обязательного согласия на обработку ПДн (152-ФЗ):
    // без consent_pd action отказывает до вызова signUp, поэтому в signup-формы
    // этих сценариев галочка проставлена (сама проверка — отдельный describe ниже).
    const fill = (form: FormData) => {
      form.set('email', 'guest@example.test');
      form.set('password', 'invalid');
      if (action === signUpWithPassword) {
        form.set('confirmation', 'invalid');
        form.set('consent_pd', 'on');
      }
      return form;
    };
    it(`${name} shows error while preserving QR context`, async () => {
      const form = fill(new FormData());
      form.set('errorRedirect', '/auth/login?next=%2Fpassport%2FX');
      await expect(action(form)).rejects.toThrow('/auth/login?next=%2Fpassport%2FX&error=Invalid+credentials');
      expect(mocks.revalidate).not.toHaveBeenCalled();
    });
    it(`${name} maps a Supabase 429 response to the rate-limit message, not invalid credentials`, async () => {
      mocks.auth.mockResolvedValueOnce({ error: { status: 429, message: 'Too many requests' } });
      const form = fill(new FormData());
      const expected = `/auth/login?${new URLSearchParams({ error: RATE_LIMIT_MESSAGE }).toString()}`;
      await expect(action(form)).rejects.toThrow(expected);
      expect(mocks.revalidate).not.toHaveBeenCalled();
    });
    it(`${name} rejects a crafted external error redirect`, async () => {
      const form = fill(new FormData());
      form.set('errorRedirect', 'https://evil.example');
      await expect(action(form)).rejects.toThrow('/?error=Invalid+credentials');
    });
    it(`${name} still returns to the selected coffee on success`, async () => {
      mocks.auth.mockResolvedValue({
        data: { user: { id: 'u1' }, session: { access_token: 'token' } },
        error: null,
      });
      const form = new FormData();
      form.set('next', '/passport/X');
      if (action === signUpWithPassword) {
        form.set('password', 'invalid');
        form.set('confirmation', 'invalid');
        form.set('consent_pd', 'on');
      }
      await expect(action(form)).rejects.toThrow('/passport/X');
      expect(mocks.revalidate).toHaveBeenCalledWith('/', 'layout');
    });
  }
});

describe('signup consent on personal data (152-ФЗ)', () => {
  const signup = (overrides: Record<string, string> = {}) => {
    const form = new FormData();
    form.set('email', 'consent@example.test');
    form.set('password', 'fake-password');
    form.set('confirmation', 'fake-password');
    form.set('next', '/journey');
    for (const [key, value] of Object.entries(overrides)) form.set(key, value);
    return form;
  };

  beforeEach(() => {
    mocks.auth.mockReset().mockResolvedValue({
      data: { user: { id: 'u1' }, session: { access_token: 'token' } },
      error: null,
    });
    mocks.redirect.mockReset().mockImplementation((path: string) => { throw new Error(path); });
    mocks.revalidate.mockReset();
  });

  it('refuses signup without consent_pd before signUp is called', async () => {
    const errorQuery = new URLSearchParams({ error: CONSENT_PD_REQUIRED_MESSAGE }).toString();
    await expect(signUpWithPassword(signup())).rejects.toThrow(`/auth/login?${errorQuery}`);
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it('a crafted error redirect stays internal when consent is missing', async () => {
    const errorQuery = new URLSearchParams({ error: CONSENT_PD_REQUIRED_MESSAGE }).toString();
    await expect(signUpWithPassword(signup({ errorRedirect: 'https://evil.example' }))).rejects.toThrow(
      `/?${errorQuery}`
    );
    expect(mocks.auth).not.toHaveBeenCalled();
  });

  it('passes consent metadata to signUp options.data (notifications off by default)', async () => {
    await expect(signUpWithPassword(signup({ consent_pd: 'on' }))).rejects.toThrow('/loyalty');
    expect(mocks.auth).toHaveBeenCalledTimes(1);
    const credentials = mocks.auth.mock.calls[0][0];
    expect(credentials.options.data).toEqual(
      expect.objectContaining({
        consent_pd_accepted: true,
        consent_notifications: false,
        consent_policy_version: PRIVACY_POLICY_VERSION,
      })
    );
    expect(Number.isNaN(Date.parse(credentials.options.data.consent_pd_at))).toBe(false);
  });

  it('passes notifications opt-in when the optional checkbox is checked', async () => {
    await expect(
      signUpWithPassword(signup({ consent_pd: 'on', consent_notifications: 'on' }))
    ).rejects.toThrow('/loyalty');
    expect(mocks.auth.mock.calls[0][0].options.data.consent_notifications).toBe(true);
  });
});

describe('signup password confirmation', () => {
  beforeEach(() => {
    mocks.auth.mockReset().mockResolvedValue({
      data: { user: { id: 'u1' }, session: { access_token: 'token' } },
      error: null,
    });
    mocks.redirect.mockReset().mockImplementation((path: string) => { throw new Error(path); });
    mocks.revalidate.mockReset();
  });

  const signup = (overrides: Record<string, string> = {}) => {
    const form = new FormData();
    form.set('email', 'confirm@example.test');
    form.set('password', 'fake-password');
    form.set('confirmation', 'fake-password');
    form.set('consent_pd', 'on');
    for (const [key, value] of Object.entries(overrides)) form.set(key, value);
    return form;
  };

  it('refuses mismatched passwords before signUp is called', async () => {
    const errorQuery = new URLSearchParams({ error: PASSWORDS_MISMATCH_MESSAGE }).toString();
    await expect(signUpWithPassword(signup({ confirmation: 'other-password' }))).rejects.toThrow(
      `/auth/login?${errorQuery}`
    );
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it('refuses a crafted POST without confirmation', async () => {
    const form = signup();
    form.delete('confirmation');
    await expect(signUpWithPassword(form)).rejects.toThrow(
      `/auth/login?${new URLSearchParams({ error: PASSWORDS_MISMATCH_MESSAGE }).toString()}`
    );
    expect(mocks.auth).not.toHaveBeenCalled();
  });

  it('keeps the safe error redirect on mismatch', async () => {
    await expect(
      signUpWithPassword(signup({ confirmation: 'other', errorRedirect: 'https://evil.example' }))
    ).rejects.toThrow(`/?${new URLSearchParams({ error: PASSWORDS_MISMATCH_MESSAGE }).toString()}`);
    expect(mocks.auth).not.toHaveBeenCalled();
  });
});

describe('signup email confirmation branch', () => {
  beforeEach(() => {
    mocks.auth.mockReset();
    mocks.redirect.mockReset().mockImplementation((path: string) => { throw new Error(path); });
    mocks.revalidate.mockReset();
  });

  const signup = (overrides: Record<string, string> = {}) => {
    const form = new FormData();
    form.set('email', 'New.Guest+tag@Example.test');
    form.set('password', 'fake-password');
    form.set('confirmation', 'fake-password');
    form.set('consent_pd', 'on');
    for (const [key, value] of Object.entries(overrides)) form.set(key, value);
    return form;
  };

  it('without a session (AUTOCONFIRM=false) redirects to /auth/check-email with the trimmed email and skips revalidate', async () => {
    mocks.auth.mockResolvedValue({ data: { user: { id: 'u1' }, session: null }, error: null });
    const query = new URLSearchParams({ email: 'New.Guest+tag@Example.test' }).toString();
    await expect(signUpWithPassword(signup())).rejects.toThrow(`/auth/check-email?${query}`);
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it('without a session ignores explicit next — the guest has no session yet', async () => {
    mocks.auth.mockResolvedValue({ data: { user: { id: 'u1' }, session: null }, error: null });
    const query = new URLSearchParams({ email: 'New.Guest+tag@Example.test' }).toString();
    await expect(signUpWithPassword(signup({ next: '/passport/X' }))).rejects.toThrow(
      `/auth/check-email?${query}`
    );
  });

  it('with a session (autoconfirm/dev) keeps the old /loyalty landing', async () => {
    mocks.auth.mockResolvedValue({
      data: { user: { id: 'u1' }, session: { access_token: 'token' } },
      error: null,
    });
    await expect(signUpWithPassword(signup())).rejects.toThrow(/^\/loyalty$/);
    expect(mocks.revalidate).toHaveBeenCalledWith('/', 'layout');
  });

  it('with a session keeps an explicit next', async () => {
    mocks.auth.mockResolvedValue({
      data: { user: { id: 'u1' }, session: { access_token: 'token' } },
      error: null,
    });
    await expect(signUpWithPassword(signup({ next: '/passport/X' }))).rejects.toThrow(/^\/passport\/X$/);
  });
});

describe('login lands every role straight in its cabinet', () => {
  beforeEach(() => {
    mocks.auth.mockReset().mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    mocks.profile.mockReset();
    mocks.redirect.mockReset().mockImplementation((path: string) => { throw new Error(path); });
    mocks.revalidate.mockReset();
  });
  const login = (next?: string) => {
    const form = new FormData();
    form.set('email', 'owner@example.test');
    form.set('password', 'fake-password');
    if (next) form.set('next', next);
    return signInWithPassword(form);
  };
  for (const [role, path] of [
    ['admin', '/dashboard/admin'],
    ['roaster_admin', '/dashboard/roaster'],
    ['cafe_admin', '/dashboard/cafe'],
    ['barista', '/dashboard/barista'],
  ] as const) {
    it(`${role} from the default landing goes to ${path}`, async () => {
      mocks.profile.mockResolvedValue({ data: { role }, error: null });
      await expect(login('/journey')).rejects.toThrow(path);
      await expect(login('/')).rejects.toThrow(path);
      await expect(login()).rejects.toThrow(path);
    });
  }
  it('enthusiast from a default landing goes straight to /loyalty (no intermediate screen)', async () => {
    mocks.profile.mockResolvedValue({ data: { role: 'enthusiast' }, error: null });
    await expect(login('/journey')).rejects.toThrow(/^\/loyalty$/);
    await expect(login('/')).rejects.toThrow(/^\/loyalty$/);
    await expect(login()).rejects.toThrow(/^\/loyalty$/);
  });
  it('enthusiast with an explicit next keeps the return context', async () => {
    mocks.profile.mockResolvedValue({ data: { role: 'enthusiast' }, error: null });
    await expect(login('/passport/X')).rejects.toThrow(/^\/passport\/X$/);
    expect(mocks.profile).not.toHaveBeenCalled();
  });
  it('profile lookup failure still goes to /loyalty — never the intermediate card', async () => {
    // Регрессия приёмки владельца: «выход → вход → "Вы вошли как"». Профиль
    // не прочитался (сирота/сбой) — гость всё равно сразу в /loyalty
    // (тот же дефолт, что у getSiteSession), а не на карточку-посредника.
    mocks.profile.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(login('/')).rejects.toThrow(/^\/loyalty$/);
    await expect(login('/journey')).rejects.toThrow(/^\/loyalty$/);
    await expect(login()).rejects.toThrow(/^\/loyalty$/);
  });
  it('an explicit next wins over the role cabinet', async () => {
    mocks.profile.mockResolvedValue({ data: { role: 'cafe_admin' }, error: null });
    await expect(login('/passport/X')).rejects.toThrow(/^\/passport\/X$/);
    expect(mocks.profile).not.toHaveBeenCalled();
  });
});

describe('login with a temporary password the cafe issued', () => {
  const login = (next?: string) => {
    const form = new FormData();
    form.set('email', 'anna@example.test');
    form.set('password', 'fake-temporary-password');
    if (next) form.set('next', next);
    return signInWithPassword(form);
  };
  const userWith = (expiresAt: string) => ({
    id: 'u1',
    app_metadata: { must_change_password: true, temporary_password_expires_at: expiresAt, cafe_id: 'shop-x', barista_id: 'barista-x' },
  });
  beforeEach(() => {
    mocks.profile.mockReset().mockResolvedValue({ data: { role: 'enthusiast' } });
    mocks.signOut.mockReset().mockResolvedValue({ error: null });
    mocks.redirect.mockReset().mockImplementation((path: string) => { throw new Error(path); });
    mocks.revalidate.mockReset();
  });

  it('after 72 hours the temporary password is refused and the session is ended', async () => {
    mocks.auth.mockReset().mockResolvedValue({ data: { user: userWith('2020-01-01T00:00:00.000Z') }, error: null });
    await expect(login()).rejects.toThrow(/^\/auth\/login\?error=.*72/);
    expect(mocks.signOut).toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it('a valid temporary password goes straight to the password change for the barista cabinet', async () => {
    mocks.auth.mockReset().mockResolvedValue({ data: { user: userWith('2099-01-01T00:00:00.000Z') }, error: null });
    await expect(login()).rejects.toThrow('/auth/change-password?next=%2Fdashboard%2Fbarista');
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  // The password change saved the own password but the grant failed: the next
  // login with that own password finishes it and opens the cabinet.
  it('finishes a pending barista grant on login with the own password', async () => {
    admin.upserts.length = 0;
    mocks.auth.mockReset().mockResolvedValue({
      data: { user: { id: 'u1', app_metadata: { must_change_password: false, cafe_id: 'shop-x', barista_id: 'barista-x' } } },
      error: null,
    });
    mocks.profile.mockResolvedValueOnce({ data: { role: 'enthusiast' } }).mockResolvedValue({ data: { role: 'barista' } });
    await expect(login()).rejects.toThrow('/dashboard/barista');
    expect(admin.upserts).toEqual([{ id: 'u1', role: 'barista', cafe_id: 'shop-x', roaster_id: null, barista_id: 'barista-x' }]);
  });
});
