// Согласия при регистрации (152-ФЗ). Единый источник версии политики для
// server action (app/auth/actions.ts) и страницы /privacy: факт согласия
// фиксируется с версией, чтобы знать, на какой текст оно дано. Поднимаем
// PRIVACY_POLICY_VERSION при каждом изменении текста политики.
export const PRIVACY_POLICY_VERSION = '2026-12-07'

// Текст inline-ошибки у чекбокса (клиент) и редиректа обработчика (сервер) —
// одинаковый, чтобы обходные пути вели к одному сообщению.
export const CONSENT_PD_REQUIRED_MESSAGE =
  'Подтвердите согласие на обработку персональных данных'

// user_metadata, которую signUpWithPassword кладёт в signUp options.data:
// поля попадают в auth.users.user_metadata и зеркалируются триггером
// handle_new_user_profile (supabase/migrations/0036_profile_consent.sql) в
// public.profiles — согласие читается SQL-запросами без обращения к auth.users.
export function consentSignupData(formData: FormData) {
  return {
    consent_pd_accepted: true,
    consent_pd_at: new Date().toISOString(),
    consent_notifications: formData.get('consent_notifications') === 'on',
    consent_policy_version: PRIVACY_POLICY_VERSION,
  }
}
