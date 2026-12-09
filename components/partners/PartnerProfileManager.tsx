'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PartnerProfileKindDb, PartnerProfileRow } from '@/lib/types/database';
import {
  digitsOnly,
  EMPTY_PARTNER_PROFILE_FORM,
  LEGAL_FORM_LABELS,
  PARTNER_PROFILE_FIELD_HINTS,
  partnerProfileCompletion,
  rowToPartnerProfileFormValues,
  validatePartnerProfileForm,
  type PartnerLegalForm,
  type PartnerProfileFormValues,
} from '@/lib/types/partnerProfile';
import { fetchPartnerProfile, savePartnerProfile } from '@/lib/data/partnerProfiles';

const fieldClasses =
  'w-full rounded-md border border-powder-line bg-powder px-3 py-2 text-sm ' +
  'text-bordeaux placeholder:text-bordeaux-mute focus:border-bordeaux';

const buttonClasses =
  'inline-flex items-center justify-center rounded-md bg-bordeaux text-surface font-body ' +
  'font-medium text-sm px-4 py-2.5 hover:bg-bordeaux-deep transition-colors disabled:opacity-40 disabled:pointer-events-none';

interface Props {
  kind: PartnerProfileKindDb;
  partnerRef: string;
  // Админский режим: разрешает править флаг «собственная точка» (0053,
  // guard-триггер пропускает только role='admin').
  allowOwnFlag?: boolean;
}

// Раздел «Карточка предприятия» (0053): плашка заполненности + форма
// реквизитов. Используется кабинетами кофейни/обжарщика и админским
// редактированием (components/admin/PartnerProfileAdminCard.tsx). Сохранение
// — честное: текст ошибки PostgREST показываем как есть, после успеха
// перечитываем строку с сервера (пакет №5: никаких фальшивых успехов).
export function PartnerProfileManager({ kind, partnerRef, allowOwnFlag = false }: Props) {
  const [row, setRow] = useState<PartnerProfileRow | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [values, setValues] = useState<PartnerProfileFormValues>(EMPTY_PARTNER_PROFILE_FORM);
  const [isOwn, setIsOwn] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const reload = useCallback(async () => {
    const { row: fresh, error } = await fetchPartnerProfile(kind, partnerRef);
    if (error) {
      // Не трогаем уже загруженные значения: сброс в пустую форму при
      // временной ошибке чтения дал бы сохранение пустых реквизитов поверх
      // существующих. Ошибку показываем, форму сохраняем как есть.
      setLoadError(error);
      setLoaded(true);
      return;
    }
    setRow(fresh);
    setValues(fresh ? rowToPartnerProfileFormValues(fresh) : EMPTY_PARTNER_PROFILE_FORM);
    setIsOwn(fresh?.is_own ?? false);
    setDirty(false);
    setLoaded(true);
    setLoadError(null);
  }, [kind, partnerRef]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const completion = useMemo(() => partnerProfileCompletion(values), [values]);

  function setField<K extends keyof PartnerProfileFormValues>(field: K, value: PartnerProfileFormValues[K]) {
    setValues((current) => ({ ...current, [field]: value }));
    setDirty(true);
  }

  async function handleSave() {
    const validationErrors = validatePartnerProfileForm(values);
    setErrors(validationErrors);
    if (validationErrors.length > 0) return;
    setSaving(true);
    try {
      const result = await savePartnerProfile(kind, partnerRef, {
        ...values,
        ...(allowOwnFlag ? { is_own: isOwn } : {}),
      });
      if (!result.ok) {
        // Текст ошибки PostgREST/триггера — как есть, без переупаковки.
        setErrors([result.error]);
        return;
      }
      await reload();
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1500);
    } finally {
      setSaving(false);
    }
  }

  if (!loaded) {
    return <p className="text-sm text-bordeaux-dim">Загрузка карточки…</p>;
  }

  // Ошибка чтения БЕЗ закэшированной строки: не показываем форму вообще —
  // сохранение пустой формы затёрло бы реквизиты. Только ошибка и повтор.
  if (loadError && !row) {
    return (
      <div className="flex flex-col gap-3">
        <p className="rounded-md border border-error bg-error/10 px-4 py-3 text-sm text-error">
          Не удалось загрузить карточку: {loadError}
        </p>
        <button
          type="button"
          onClick={() => {
            setLoaded(false);
            void reload();
          }}
          className="inline-flex w-fit items-center justify-center rounded-md border border-powder-line text-bordeaux text-xs px-3 py-2 hover:border-coral transition-colors"
        >
          Попробовать снова
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {loadError && (
        <p className="rounded-md border border-error bg-error/10 px-4 py-3 text-sm text-error">
          Не удалось обновить данные карточки: {loadError}
        </p>
      )}
      {/* Плашка заполненности: считается на клиенте из того же набора
          обязательных полей, что и статусы реестра админа. */}
      {completion.status === 'filled' ? (
        <p className="rounded-md border border-coral bg-coral-light/10 px-4 py-3 text-sm text-bordeaux">
          Карточка заполнена.
        </p>
      ) : (
        <p className="rounded-md border border-powder-line bg-surface px-4 py-3 text-sm text-bordeaux">
          Заполните карточку — осталось {completion.missingCount}{' '}
          {plural(completion.missingCount, 'обязательное поле', 'обязательных поля', 'обязательных полей')}.
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="block text-xs text-bordeaux-dim mb-1">Организационно-правовая форма</span>
          <select
            value={values.legal_form}
            onChange={(e) => setField('legal_form', e.target.value as '' | PartnerLegalForm)}
            className={fieldClasses}
          >
            <option value="">— не выбрано</option>
            <option value="ip">{LEGAL_FORM_LABELS.ip}</option>
            <option value="ooo">{LEGAL_FORM_LABELS.ooo}</option>
          </select>
        </label>
        <Field label="Наименование организации *" value={values.legal_name} onChange={(v) => setField('legal_name', v)} placeholder="ООО «Кофейня» / ИП Иванова Анна Сергеевна" />
        <Field label={PARTNER_PROFILE_FIELD_HINTS.inn} value={values.inn} onChange={(v) => setField('inn', digitsOnly(v))} digits />
        <Field label={PARTNER_PROFILE_FIELD_HINTS.ogrn} value={values.ogrn} onChange={(v) => setField('ogrn', digitsOnly(v))} digits />
        <Field label={PARTNER_PROFILE_FIELD_HINTS.bank_account} value={values.bank_account} onChange={(v) => setField('bank_account', digitsOnly(v))} digits />
        <Field label="Наименование банка" value={values.bank_name} onChange={(v) => setField('bank_name', v)} />
        <Field label={PARTNER_PROFILE_FIELD_HINTS.bik} value={values.bik} onChange={(v) => setField('bik', digitsOnly(v))} digits />
        <Field label={PARTNER_PROFILE_FIELD_HINTS.corr_account} value={values.corr_account} onChange={(v) => setField('corr_account', digitsOnly(v))} digits />
        <Field label="Юридический адрес" value={values.legal_address} onChange={(v) => setField('legal_address', v)} wide />
        <Field label="Фактический адрес *" value={values.actual_address} onChange={(v) => setField('actual_address', v)} wide />
        <Field label="Контактное лицо (ФИО) *" value={values.contact_person} onChange={(v) => setField('contact_person', v)} />
        <Field label="Должность контактного лица" value={values.contact_position} onChange={(v) => setField('contact_position', v)} />
        <Field label="Контактный телефон *" value={values.contact_phone} onChange={(v) => setField('contact_phone', v)} placeholder="+7 …" />
        <Field label="Контактный e-mail *" value={values.contact_email} onChange={(v) => setField('contact_email', v)} placeholder="name@example.com" />
      </div>

      {allowOwnFlag && (
        <label className="flex items-center gap-2 text-sm text-bordeaux">
          <input
            type="checkbox"
            checked={isOwn}
            onChange={(e) => {
              setIsOwn(e.target.checked);
              setDirty(true);
            }}
            className="rounded border-powder-line"
          />
          Собственная точка — участие без оплаты (счета не выставляются)
        </label>
      )}

      <div>
        <button type="button" disabled={!dirty || saving} onClick={handleSave} className={buttonClasses}>
          {saving ? 'Сохраняем…' : savedFlash ? 'Сохранено!' : 'Сохранить карточку'}
        </button>
        {errors.length > 0 && (
          <ul className="mt-3 flex flex-col gap-1">
            {errors.map((message) => (
              <li key={message} className="text-xs text-error">
                {message}
              </li>
            ))}
          </ul>
        )}
      </div>

      {row && (
        <p className="text-[11px] text-bordeaux-dim">
          Обновлено: {new Date(row.updated_at).toLocaleString('ru-RU')}
        </p>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  digits = false,
  wide = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  digits?: boolean;
  wide?: boolean;
}) {
  return (
    <label className={`block ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="block text-xs text-bordeaux-dim mb-1">{label}</span>
      <input
        value={value}
        inputMode={digits ? 'numeric' : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={fieldClasses}
        placeholder={placeholder}
      />
    </label>
  );
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod100 = Math.abs(n) % 100;
  const mod10 = mod100 % 10;
  if (mod100 > 10 && mod100 < 20) return many;
  if (mod10 > 1 && mod10 < 5) return few;
  if (mod10 === 1) return one;
  return many;
}
