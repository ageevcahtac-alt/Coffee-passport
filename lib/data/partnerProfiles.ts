'use client';

import type { PartnerProfileKindDb, PartnerProfileRow, PartnerProfileUpsert } from '@/lib/types/database';
import type { PartnerProfileFormValues } from '@/lib/types/partnerProfile';
import { getBrowserSupabaseClient } from '@/lib/supabase/browserClient';

// Карточка предприятия (0053) — клиентский слой. Чтение возвращает
// { row, error }: row=null + error — сбой PostgREST (миграция не накатана,
// офлайн, отказ RLS), row=null + error=null — карточки ещё нет; интерфейс
// показывает error честно, а не маскирует сбой под пустую карточку. Запись
// возвращает { ok, error? } — текст ошибки как есть (пакет №5: после
// сохранения — перечитывание с сервера).

export type SavePartnerProfileResult = { ok: true } | { ok: false; error: string };

// Чтение с честной ошибкой: row=null + error — сбой PostgREST (миграция не
// накатана, офлайн, отказ RLS), row=null + error=null — карточки ещё нет.
// Вызывающий показывает error как есть, а не притворяется пустым состоянием.
export type FetchPartnerProfileResult = { row: PartnerProfileRow | null; error: string | null };

export async function fetchPartnerProfile(
  kind: PartnerProfileKindDb,
  partnerRef: string
): Promise<FetchPartnerProfileResult> {
  const { data, error } = await getBrowserSupabaseClient()
    .from('partner_profiles')
    .select('*')
    .eq('partner_kind', kind)
    .eq('partner_ref', partnerRef)
    .maybeSingle();
  if (error) return { row: null, error: error.message };
  return { row: (data as PartnerProfileRow | null) ?? null, error: null };
}

// Все карточки сразу — реестр админа (RLS отдаёт admin'у всё; у партнёра
// выборка молча пустая, он этой функцией не пользуется). Ошибка → [].
export async function fetchAllPartnerProfiles(): Promise<PartnerProfileRow[]> {
  const { data } = await getBrowserSupabaseClient().from('partner_profiles').select('*');
  return Array.isArray(data) ? (data as PartnerProfileRow[]) : [];
}

// Сохранение карточки: явный update→insert вместо PostgREST-upsert, чтобы
// не зависеть от того, как сервер строит SET ON CONFLICT по отсутствующим
// колонкам (is_own партнёру трогать нельзя ни при каких обстоятельствах).
// is_own шлёт только админский UI. Гонка двух первых сохранений ловится
// unique-индексом и честно доигрывается повторным update. После сохранения
// вызывающий перечитывает строку с сервера (пакет №5).
export async function savePartnerProfile(
  kind: PartnerProfileKindDb,
  partnerRef: string,
  values: PartnerProfileFormValues & { is_own?: boolean }
): Promise<SavePartnerProfileResult> {
  const client = getBrowserSupabaseClient();
  const { data: existing, error: readError } = await client
    .from('partner_profiles')
    .select('id')
    .eq('partner_kind', kind)
    .eq('partner_ref', partnerRef)
    .maybeSingle();
  if (readError) return { ok: false, error: readError.message };

  const payload: Partial<PartnerProfileUpsert> = {
    legal_form: values.legal_form === '' ? null : values.legal_form,
    legal_name: values.legal_name.trim() || null,
    inn: values.inn.trim() || null,
    ogrn: values.ogrn.trim() || null,
    bank_account: values.bank_account.trim() || null,
    bank_name: values.bank_name.trim() || null,
    bik: values.bik.trim() || null,
    corr_account: values.corr_account.trim() || null,
    legal_address: values.legal_address.trim() || null,
    actual_address: values.actual_address.trim() || null,
    contact_person: values.contact_person.trim() || null,
    contact_position: values.contact_position.trim() || null,
    contact_phone: values.contact_phone.trim() || null,
    contact_email: values.contact_email.trim() || null,
    updated_at: new Date().toISOString(),
  };
  // is_own не шлём из кабинета партнёра (guard-триггер 0053 всё равно
  // отсекает), админский UI передаёт явно.
  if (values.is_own !== undefined) payload.is_own = values.is_own;

  if (existing) {
    const { error } = await client.from('partner_profiles').update(payload).eq('id', existing.id);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }

  const insertPayload: PartnerProfileUpsert = { partner_kind: kind, partner_ref: partnerRef, ...payload };
  const { error } = await client.from('partner_profiles').insert(insertPayload);
  if (!error) return { ok: true };
  if (error.code === '23505') {
    // Параллельное первое сохранение той же карточки успело раньше.
    const retry = await client
      .from('partner_profiles')
      .update(payload)
      .eq('partner_kind', kind)
      .eq('partner_ref', partnerRef);
    if (retry.error) return { ok: false, error: retry.error.message };
    return { ok: true };
  }
  return { ok: false, error: error.message };
}
