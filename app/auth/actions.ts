'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PILOT_STAFF_PASSWORD, PILOT_STAFF_ROLES, type PilotStaffRole } from '@/lib/auth/pilotStaff'
import { authErrorPath, safeNextPath } from '@/lib/auth/safeRedirect'
import { CONSENT_PD_REQUIRED_MESSAGE, consentSignupData } from '@/lib/auth/consent'
import { PASSWORDS_MISMATCH_MESSAGE, passwordsMatch } from '@/lib/auth/passwordValidation'
import { mapAuthErrorMessage } from '@/lib/auth/authError'
import { TEMPORARY_PASSWORD_EXPIRED_MESSAGE, pendingBaristaBinding, temporaryPasswordState } from '@/lib/auth/temporaryPassword'
import { grantPendingBaristaRights } from '@/lib/auth/grantBaristaRights'
import { createAdminSupabaseClient } from '@/lib/supabase/adminClient'
import { cabinetPathFor, isStaffRole } from '@/lib/auth/cabinet'
import type { ProfileRole } from '@/lib/types/database'

export async function signInWithPassword(formData: FormData) {
  const supabase = await createClient()

  const email = String(formData.get('email') || '')
  const password = String(formData.get('password') || '')
  const next = safeNextPath(String(formData.get('next') || '/'))
  // Which page's form submitted this — /auth/login's standalone form vs the
  // enthusiast form embedded on the landing page — so a failed attempt
  // bounces back to where the guest actually was, not always /auth/login.
  const errorRedirect = safeNextPath(String(formData.get('errorRedirect') || '/auth/login'))

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  })

  if (error) {
    redirect(authErrorPath(errorRedirect, mapAuthErrorMessage(error)))
  }

  // A temporary password the cafe issued: 72 hours, then refused (the cafe
  // can issue a new one); while valid it leads only to the password change.
  const temporary = temporaryPasswordState(data?.user)
  if (temporary === 'expired') {
    await supabase.auth.signOut()
    redirect(authErrorPath(errorRedirect, TEMPORARY_PASSWORD_EXPIRED_MESSAGE))
  }
  if (temporary === 'active') {
    const target = next === '/' || next === '/journey' ? '/dashboard/barista' : next
    redirect(`/auth/change-password?next=${encodeURIComponent(target)}`)
  }

  // Own password already set, but the barista grant after it did not go
  // through (app/auth/change-password/actions.ts): finish it now.
  const binding = data?.user ? pendingBaristaBinding(data.user) : null
  if (binding && data?.user) {
    const { data: current } = await supabase.from('profiles').select('role').eq('id', data.user.id).maybeSingle()
    if (current?.role !== 'barista') {
      try {
        await grantPendingBaristaRights(createAdminSupabaseClient(), data.user.id, binding)
      } catch (error) {
        console.error('[login] pending barista grant failed:', error instanceof Error ? error.message : 'unknown')
      }
    }
  }

  // The form's default landings ('/' from /auth/login, '/journey' from the
  // homepage) route by role — nobody stops on the homepage's intermediate
  // "Вы вошли как / Перейти в кабинет" card after signing in (package №3):
  // staff goes to its own cabinet (as before), the enthusiast goes straight
  // to /loyalty. An explicit `next` (QR passport, requireStaffRole's bounce
  // back to a dashboard) still wins — that is return context, not a default.
  let destination = next
  if ((next === '/' || next === '/journey') && data?.user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', data.user.id)
      .maybeSingle()
    // Профиль не прочитался (строки нет — сирота/триггер, сбой запроса) —
    // тот же дефолт, что и у getSiteSession: энтузиаст. Иначе destination
    // остаётся '/' и гость приземляется на карточку-посредника (замечание
    // владельца после приёмки: «выход → вход → "Вы вошли как"»).
    const role = (profile?.role as ProfileRole | undefined) ?? 'enthusiast'
    destination = isStaffRole(role) ? cabinetPathFor(role) : '/loyalty'
  }

  revalidatePath('/', 'layout')
  redirect(destination)
}

export async function signUpWithPassword(formData: FormData) {
  const supabase = await createClient()

  const email = String(formData.get('email') || '')
  const password = String(formData.get('password') || '')
  const confirmation = String(formData.get('confirmation') || '')
  const next = safeNextPath(String(formData.get('next') || '/'))
  const errorRedirect = safeNextPath(String(formData.get('errorRedirect') || '/auth/login'))

  // 152-ФЗ: регистрация без согласия на обработку ПДн невозможна. Гард на
  // сервере обязателен — прямой POST к action обошёл бы клиентские кнопку
  // disabled и onSubmit-проверку (EnthusiastAuthForm).
  if (formData.get('consent_pd') !== 'on') {
    redirect(authErrorPath(errorRedirect, CONSENT_PD_REQUIRED_MESSAGE))
  }

  if (!passwordsMatch(password, confirmation)) {
    redirect(authErrorPath(errorRedirect, PASSWORDS_MISMATCH_MESSAGE))
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: consentSignupData(formData) },
  })

  if (error) {
    redirect(authErrorPath(errorRedirect, mapAuthErrorMessage(error)))
  }

  // При включённом подтверждении email (AUTOCONFIRM=false на проде) signUp
  // создаёт аккаунт без сессии: на /loyalty гостя ждёт баунс. Отправляем на
  // «Проверь почту»; при autoconfirm (dev) сессия есть — входим как раньше.
  if (!data.session) {
    redirect(`/auth/check-email?email=${encodeURIComponent(email.trim())}`)
  }

  // Дефолтные лендинги формы (та же пара, что у входа) ведут энтузиаста сразу
  // в /loyalty: регистрация с /auth/login не должна приземляться на карточку
  // «Вы вошли как» на главной. Явный next (QR-паспорт) сохраняет контекст.
  revalidatePath('/', 'layout')
  redirect(next === '/' || next === '/journey' ? '/loyalty' : next)
}

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
  redirect('/auth/login')
}

// Dev-only, zero-setup convenience for DevRoleSwitcher's Кофейня/
// Обжарщик/Бариста buttons (components/dev/DevRoleSwitcher.tsx): each one
// is a fixed *@test.com pilot account (see lib/auth/pilotStaff.ts) that
// this action signs into, auto-creating it on first click if it doesn't
// exist yet, then seeds/heals its role via the
// public.dev_seed_staff_profile() RPC (see
// supabase/migrations/0008_dev_seed_staff_profile.sql) before landing on
// the dashboard. Every step is a real Supabase call — signInWithPassword,
// signUp, an RPC gated server-side by an email allowlist — nothing here
// fabricates a session or bypasses requireStaffRole.ts's own check; it
// just automates what a human would otherwise type by hand.
//
// The one thing this can't work around: if this Supabase project has
// "Confirm email" enabled (Authentication → Providers → Email), signUp
// won't hand back an active session until the address is confirmed, and
// there's no inbox for a *@test.com fixture to confirm from. If that's
// the case here, disable it once for this project — everything else is
// already zero-touch.
export async function signInAsPilotStaff(formData: FormData) {
  // Server-side re-check of the same gate DevRoleSwitcher hides its
  // buttons behind — a crafted direct POST to this action must not be
  // able to skip the client-side gate. See
  // docs/reports/COFFEE_PASSPORT_PRODUCTION_READINESS_AUDIT.md and
  // 0029_pilot_demo_kill_switch.sql for the DB-level gate on the RPC
  // this action calls next.
  if (process.env.NEXT_PUBLIC_PILOT_DEMO_ENABLED !== 'true') {
    redirect('/')
  }

  const role = String(formData.get('role') || '') as PilotStaffRole
  const target = PILOT_STAFF_ROLES.find((candidate) => candidate.role === role)

  if (!target) {
    redirect('/')
  }

  const supabase = await createClient()
  const credentials = { email: target.email, password: PILOT_STAFF_PASSWORD }

  const { error: signInError } = await supabase.auth.signInWithPassword(credentials)

  if (signInError) {
    // Most likely cause: this pilot account doesn't exist on this
    // Supabase project yet — create it. If some other problem caused the
    // sign-in to fail, signUp will surface its own (different) error
    // below instead of silently retrying forever.
    const { data: signUpData, error: signUpError } = await supabase.auth.signUp(credentials)

    if (signUpError) {
      redirect(
        `/auth/login?next=${encodeURIComponent(target.dashboardPath)}&error=${encodeURIComponent(
          `Не удалось создать демо-аккаунт «${target.label}»: ${signUpError.message}`
        )}`
      )
    }

    if (!signUpData.session) {
      redirect(
        `/auth/login?next=${encodeURIComponent(target.dashboardPath)}&error=${encodeURIComponent(
          `Демо-аккаунт «${target.label}» создан, но проект Supabase требует подтверждения email — отключите "Confirm email" в Authentication → Providers для мгновенного входа.`
        )}`
      )
    }
  }

  // Idempotent — also heals the profile if it somehow reverted to the
  // trigger's default 'enthusiast' role, so this is safe to run on every
  // click, not just the first one.
  const { error: seedError } = await supabase.rpc('dev_seed_staff_profile')

  if (seedError) {
    redirect(
      `/auth/login?next=${encodeURIComponent(target.dashboardPath)}&error=${encodeURIComponent(
        `Не удалось назначить роль «${target.label}»: ${seedError.message}`
      )}`
    )
  }

  revalidatePath('/', 'layout')
  redirect(target.dashboardPath)
}
