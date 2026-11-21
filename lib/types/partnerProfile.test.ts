import { describe, expect, it } from 'vitest';
import {
  digitsOnly,
  EMPTY_PARTNER_PROFILE_FORM,
  isValidBik,
  isValidBankAccount,
  isValidCorrAccount,
  isValidInn,
  isValidOgrn,
  partnerProfileCompletion,
  rowToPartnerProfileFormValues,
  validatePartnerProfileForm,
  type PartnerProfileFormValues,
} from './partnerProfile';

// Форматные проверки — зеркала CHECK-ограничений 0053; на каждое поле верные
// и неверные значения (границы длин важнее «случайных» строк).

describe('isValidInn (ИНН — 10 или 12 цифр)', () => {
  it('принимает 10 и 12 цифр', () => {
    expect(isValidInn('1234567890')).toBe(true);
    expect(isValidInn('123456789012')).toBe(true);
  });
  it('отклоняет 9, 11, 13 цифр, буквы и пустую строку', () => {
    expect(isValidInn('123456789')).toBe(false);
    expect(isValidInn('12345678901')).toBe(false);
    expect(isValidInn('1234567890123')).toBe(false);
    expect(isValidInn('123456789a')).toBe(false);
    expect(isValidInn('')).toBe(false);
  });
});

describe('isValidOgrn (ОГРН — 13 или 15 цифр)', () => {
  it('принимает 13 и 15 цифр', () => {
    expect(isValidOgrn('1234567890123')).toBe(true);
    expect(isValidOgrn('123456789012345')).toBe(true);
  });
  it('отклоняет 12, 14, 16 цифр и не-цифры', () => {
    expect(isValidOgrn('123456789012')).toBe(false);
    expect(isValidOgrn('12345678901234')).toBe(false);
    expect(isValidOgrn('1234567890123456')).toBe(false);
    expect(isValidOgrn('123456789012x')).toBe(false);
  });
});

describe('isValidBankAccount / isValidCorrAccount (ровно 20 цифр)', () => {
  it('принимают 20 цифр', () => {
    expect(isValidBankAccount('40702810123456789012')).toBe(true);
    expect(isValidCorrAccount('30101810400000000225')).toBe(true);
  });
  it('отклоняют 19 и 21 цифру', () => {
    expect(isValidBankAccount('4070281012345678901')).toBe(false);
    expect(isValidBankAccount('407028101234567890123')).toBe(false);
    expect(isValidCorrAccount('3010181040000000022')).toBe(false);
  });
});

describe('isValidBik (ровно 9 цифр)', () => {
  it('принимает 9 цифр', () => {
    expect(isValidBik('044525225')).toBe(true);
  });
  it('отклоняет 8 и 10 цифр', () => {
    expect(isValidBik('04452522')).toBe(false);
    expect(isValidBik('0445252250')).toBe(false);
  });
});

function filledForm(overrides: Partial<PartnerProfileFormValues> = {}): PartnerProfileFormValues {
  return {
    ...EMPTY_PARTNER_PROFILE_FORM,
    legal_name: 'ООО «Кофейня»',
    inn: '1234567890',
    contact_person: 'Иванова Анна',
    contact_phone: '+7 900 000-00-00',
    contact_email: 'cafe@example.com',
    actual_address: 'СПб, Невский пр., 1',
    ...overrides,
  };
}

describe('partnerProfileCompletion (заполненность по обязательным полям)', () => {
  it('filled — все 6 обязательных полей', () => {
    const result = partnerProfileCompletion(filledForm());
    expect(result.status).toBe('filled');
    expect(result.missingCount).toBe(0);
    expect(result.missing).toEqual([]);
  });
  it('partial — часть обязательных, перечисляет недостающие', () => {
    const result = partnerProfileCompletion(filledForm({ inn: '', contact_email: ' ' }));
    expect(result.status).toBe('partial');
    expect(result.missing).toEqual(['inn', 'contact_email']);
    expect(result.missingCount).toBe(2);
  });
  it('empty — ни одного обязательного', () => {
    const result = partnerProfileCompletion(EMPTY_PARTNER_PROFILE_FORM);
    expect(result.status).toBe('empty');
    expect(result.missingCount).toBe(6);
  });
  it('необязательные поля не влияют на заполненность', () => {
    const result = partnerProfileCompletion(filledForm({ ogrn: '', bank_name: '' }));
    expect(result.status).toBe('filled');
  });
});

describe('validatePartnerProfileForm', () => {
  it('чистая форма — без ошибок', () => {
    expect(validatePartnerProfileForm(filledForm())).toEqual([]);
  });
  it('пустые обязательные поля НЕ блокируют сохранение (плашка считает их сама)', () => {
    expect(validatePartnerProfileForm(EMPTY_PARTNER_PROFILE_FORM)).toEqual([]);
  });
  it('неверный ИНН/счёт/БИК — ошибка с подсказкой формата', () => {
    const errors = validatePartnerProfileForm(
      filledForm({ inn: '123', bank_account: '123', bik: '123', corr_account: '123', ogrn: '123' })
    );
    expect(errors.some((m) => m.includes('ИНН — 10 или 12 цифр'))).toBe(true);
    expect(errors.some((m) => m.includes('Расчётный счёт — 20 цифр'))).toBe(true);
    expect(errors.some((m) => m.includes('БИК — 9 цифр'))).toBe(true);
    expect(errors.some((m) => m.includes('Корреспондентский счёт — 20 цифр'))).toBe(true);
    expect(errors.some((m) => m.includes('ОГРН — 13 или 15 цифр'))).toBe(true);
  });
  it('верные форматы — без ошибок', () => {
    expect(
      validatePartnerProfileForm(
        filledForm({
          inn: '123456789012',
          ogrn: '123456789012345',
          bank_account: '40702810123456789012',
          bik: '044525225',
          corr_account: '30101810400000000225',
        })
      )
    ).toEqual([]);
  });
  it('некорректный e-mail — ошибка', () => {
    expect(validatePartnerProfileForm(filledForm({ contact_email: 'not-an-email' }))).toHaveLength(1);
  });
});

describe('rowToPartnerProfileFormValues', () => {
  it('NULL/пустые превращает в пустые строки', () => {
    const values = rowToPartnerProfileFormValues({
      legal_form: null,
      legal_name: null,
      inn: null,
      ogrn: null,
      bank_account: null,
      bank_name: null,
      bik: null,
      corr_account: null,
      legal_address: null,
      actual_address: null,
      contact_person: null,
      contact_position: null,
      contact_phone: null,
      contact_email: null,
    });
    expect(values).toEqual(EMPTY_PARTNER_PROFILE_FORM);
  });
  it('сохраняет заполненные значения', () => {
    const values = rowToPartnerProfileFormValues({
      legal_form: 'ip',
      legal_name: 'ИП Иванов',
      inn: '123456789012',
      ogrn: '123456789012345',
      bank_account: '40702810123456789012',
      bank_name: 'Банк',
      bik: '044525225',
      corr_account: '30101810400000000225',
      legal_address: 'юр. адрес',
      actual_address: 'факт. адрес',
      contact_person: 'Иванов И.И.',
      contact_position: 'директор',
      contact_phone: '+7…',
      contact_email: 'ip@example.com',
    });
    expect(values.legal_form).toBe('ip');
    expect(values.legal_name).toBe('ИП Иванов');
    expect(values.inn).toBe('123456789012');
  });
});

describe('digitsOnly', () => {
  it('убирает всё, кроме цифр', () => {
    expect(digitsOnly('40702 810 1-2')).toBe('4070281012');
    expect(digitsOnly('ИНН 1234abc')).toBe('1234');
    expect(digitsOnly('')).toBe('');
  });
});
