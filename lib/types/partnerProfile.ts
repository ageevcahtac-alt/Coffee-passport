// Карточка предприятия партнёра (0053) — доменные типы, форматы реквизитов
// и заполненность. Здесь только деривации и клиентская валидация для
// мгновенной подсветки: последнее слово за CHECK-ограничениями миграции
// 0053_partner_profiles.sql, форматы дублируются дословно.

export type PartnerProfileKind = 'cafe' | 'roastery';

export type PartnerLegalForm = 'ip' | 'ooo';

export const PARTNER_PROFILE_KIND_LABELS: Record<PartnerProfileKind, string> = {
  cafe: 'Кофейня',
  roastery: 'Обжарщик',
};

export const LEGAL_FORM_LABELS: Record<PartnerLegalForm, string> = {
  ip: 'ИП',
  ooo: 'ООО',
};

// Форматные проверки — зеркала CHECK-ограничений 0053.
const INN = /^[0-9]{10}([0-9]{2})?$/;
const OGRN = /^[0-9]{13}([0-9]{2})?$/;
const ACCOUNT_20 = /^[0-9]{20}$/;
const BIK = /^[0-9]{9}$/;

export function isValidInn(value: string): boolean {
  return INN.test(value);
}

export function isValidOgrn(value: string): boolean {
  return OGRN.test(value);
}

export function isValidBankAccount(value: string): boolean {
  return ACCOUNT_20.test(value);
}

export function isValidCorrAccount(value: string): boolean {
  return ACCOUNT_20.test(value);
}

export function isValidBik(value: string): boolean {
  return BIK.test(value);
}

export const PARTNER_PROFILE_FIELD_HINTS = {
  inn: 'ИНН — 10 или 12 цифр',
  ogrn: 'ОГРН — 13 или 15 цифр',
  bank_account: 'Расчётный счёт — 20 цифр',
  bik: 'БИК — 9 цифр',
  corr_account: 'Корреспондентский счёт — 20 цифр',
} as const;

// Значения формы карточки. Пустая строка = «не заполнено» (в базе — NULL);
// форматные поля хранят только цифры — клиент чистит ввод от прочего.
export interface PartnerProfileFormValues {
  legal_form: '' | PartnerLegalForm;
  legal_name: string;
  inn: string;
  ogrn: string;
  bank_account: string;
  bank_name: string;
  bik: string;
  corr_account: string;
  legal_address: string;
  actual_address: string;
  contact_person: string;
  contact_position: string;
  contact_phone: string;
  contact_email: string;
}

export const EMPTY_PARTNER_PROFILE_FORM: PartnerProfileFormValues = {
  legal_form: '',
  legal_name: '',
  inn: '',
  ogrn: '',
  bank_account: '',
  bank_name: '',
  bik: '',
  corr_account: '',
  legal_address: '',
  actual_address: '',
  contact_person: '',
  contact_position: '',
  contact_phone: '',
  contact_email: '',
};

// Обязательные поля заполненности карточки (правило владельца).
export const PARTNER_PROFILE_REQUIRED_FIELDS = [
  'legal_name',
  'inn',
  'contact_person',
  'contact_phone',
  'contact_email',
  'actual_address',
] as const satisfies readonly (keyof PartnerProfileFormValues)[];

export type PartnerProfileStatus = 'filled' | 'partial' | 'empty';

export interface PartnerProfileCompletion {
  status: PartnerProfileStatus;
  missing: (keyof PartnerProfileFormValues)[];
  missingCount: number;
}

function isFilled(value: string): boolean {
  return value.trim().length > 0;
}

// Заполненность: все обязательные — 'filled'; часть — 'partial'; ни одного —
// 'empty'. Именно эти три статуса показывает реестр админа; плашка в
// кабинете партнёра считает missingCount.
export function partnerProfileCompletion(values: PartnerProfileFormValues): PartnerProfileCompletion {
  const missing = PARTNER_PROFILE_REQUIRED_FIELDS.filter((field) => !isFilled(values[field]));
  const present = PARTNER_PROFILE_REQUIRED_FIELDS.length - missing.length;
  const status: PartnerProfileStatus = missing.length === 0 ? 'filled' : present === 0 ? 'empty' : 'partial';
  return { status, missing, missingCount: missing.length };
}

export const PARTNER_PROFILE_STATUS_LABELS: Record<PartnerProfileStatus, string> = {
  filled: 'заполнена',
  partial: 'частично',
  empty: 'не заполнена',
};

// Валидация формы перед отправкой. Проверяет только ФОРМАТЫ того, что
// заполнено: пустые обязательные поля не блокируют сохранение — частично
// заполненная карточка законна, плашка заполненности считает недостающее
// сама (partnerProfileCompletion). Возвращает человекочитаемые сообщения.
export function validatePartnerProfileForm(values: PartnerProfileFormValues): string[] {
  const errors: string[] = [];
  if (values.legal_form !== '' && values.legal_form !== 'ip' && values.legal_form !== 'ooo') {
    errors.push('Выберите организационно-правовую форму.');
  }
  if (values.inn.trim() !== '' && !isValidInn(values.inn.trim())) errors.push(PARTNER_PROFILE_FIELD_HINTS.inn + '.');
  if (values.ogrn.trim() !== '' && !isValidOgrn(values.ogrn.trim())) errors.push(PARTNER_PROFILE_FIELD_HINTS.ogrn + '.');
  if (values.bank_account.trim() !== '' && !isValidBankAccount(values.bank_account.trim()))
    errors.push(PARTNER_PROFILE_FIELD_HINTS.bank_account + '.');
  if (values.bik.trim() !== '' && !isValidBik(values.bik.trim())) errors.push(PARTNER_PROFILE_FIELD_HINTS.bik + '.');
  if (values.corr_account.trim() !== '' && !isValidCorrAccount(values.corr_account.trim()))
    errors.push(PARTNER_PROFILE_FIELD_HINTS.corr_account + '.');
  if (values.contact_email.trim() !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.contact_email.trim())) {
    errors.push('Проверьте контактный e-mail.');
  }
  return errors;
}

// Строка БД -> значения формы (NULL/пусто -> пустая строка, «не заполнено»).
export function rowToPartnerProfileFormValues(row: {
  legal_form: 'ip' | 'ooo' | null;
  legal_name: string | null;
  inn: string | null;
  ogrn: string | null;
  bank_account: string | null;
  bank_name: string | null;
  bik: string | null;
  corr_account: string | null;
  legal_address: string | null;
  actual_address: string | null;
  contact_person: string | null;
  contact_position: string | null;
  contact_phone: string | null;
  contact_email: string | null;
}): PartnerProfileFormValues {
  return {
    legal_form: row.legal_form ?? '',
    legal_name: row.legal_name ?? '',
    inn: row.inn ?? '',
    ogrn: row.ogrn ?? '',
    bank_account: row.bank_account ?? '',
    bank_name: row.bank_name ?? '',
    bik: row.bik ?? '',
    corr_account: row.corr_account ?? '',
    legal_address: row.legal_address ?? '',
    actual_address: row.actual_address ?? '',
    contact_person: row.contact_person ?? '',
    contact_position: row.contact_position ?? '',
    contact_phone: row.contact_phone ?? '',
    contact_email: row.contact_email ?? '',
  };
}

// Для форматных полей ввод принимаем только цифры (маска): неполный ввод
// пропускаем, валидация целиком скажет про формат.
export function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, '');
}
