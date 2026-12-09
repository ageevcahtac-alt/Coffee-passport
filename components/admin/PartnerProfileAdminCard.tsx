'use client';

import { useState } from 'react';
import type { PartnerProfileKindDb, PartnerProfileRow } from '@/lib/types/database';
import {
  LEGAL_FORM_LABELS,
  PARTNER_PROFILE_STATUS_LABELS,
  rowToPartnerProfileFormValues,
  partnerProfileCompletion,
} from '@/lib/types/partnerProfile';
import { PartnerProfileManager } from '@/components/partners/PartnerProfileManager';

const STATUS_BADGE_CLASSES = {
  filled: 'border-coral bg-coral-light/10 text-bordeaux',
  partial: 'border-bordeaux-mute bg-surface text-bordeaux',
  empty: 'border-dashed border-bordeaux-mute bg-surface text-bordeaux-dim',
} as const;

// Карточка предприятия в реестре админа (0053): статус заполненности,
// раскрытие полных реквизитов с быстрыми действиями (tel:/mailto:) и
// редактирование той же формой, что в кабинете партнёра (+ флаг is_own).
export function PartnerProfileAdminCard({
  kind,
  partnerRef,
  profile,
  onChanged,
}: {
  kind: PartnerProfileKindDb;
  partnerRef: string;
  profile: PartnerProfileRow | null;
  onChanged: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);

  const completion = partnerProfileCompletion(rowToPartnerProfileFormValues(profile ?? EMPTY_ROW));

  return (
    <div className="rounded-md border border-powder-line bg-powder px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-bordeaux-dim">Карточка предприятия:</span>
        <span className={`rounded-full border px-2.5 py-0.5 text-[11px] ${STATUS_BADGE_CLASSES[completion.status]}`}>
          {PARTNER_PROFILE_STATUS_LABELS[completion.status]}
        </span>
        {profile?.is_own && (
          <span className="rounded-full border border-coral bg-coral-light/10 px-2.5 py-0.5 text-[11px] text-bordeaux">
            собственная точка
          </span>
        )}
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="ml-auto text-xs text-bordeaux underline underline-offset-2 hover:text-bordeaux"
        >
          {expanded ? 'Свернуть' : 'Показать карточку'}
        </button>
      </div>

      {expanded && (
        <div className="mt-4">
          {editing ? (
            <>
              <PartnerProfileManager
                kind={kind}
                partnerRef={partnerRef}
                allowOwnFlag
                // key заставляет форму перечитать свежую строку после
                // переключения режима/сохранения.
                key={`${profile?.id ?? 'new'}`}
              />
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  onChanged();
                }}
                className="mt-4 text-xs text-bordeaux underline underline-offset-2 hover:text-bordeaux"
              >
                Закрыть редактирование
              </button>
            </>
          ) : profile ? (
            <>
              <dl className="flex flex-col gap-1.5 mb-4">
                <InfoRow label="Юр. форма" value={profile.legal_form ? LEGAL_FORM_LABELS[profile.legal_form] : null} />
                <InfoRow label="Наименование" value={profile.legal_name} />
                <InfoRow label="ИНН" value={profile.inn} />
                <InfoRow label="ОГРН" value={profile.ogrn} />
                <InfoRow label="Расчётный счёт" value={profile.bank_account} />
                <InfoRow label="Банк" value={profile.bank_name} />
                <InfoRow label="БИК" value={profile.bik} />
                <InfoRow label="Корсчёт" value={profile.corr_account} />
                <InfoRow label="Юридический адрес" value={profile.legal_address} />
                <InfoRow label="Фактический адрес" value={profile.actual_address} />
                <InfoRow label="Контактное лицо" value={profile.contact_person} />
                <InfoRow label="Должность" value={profile.contact_position} />
                {profile.contact_phone && (
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <dt className="text-bordeaux-dim shrink-0">Телефон</dt>
                    <dd>
                      <a href={`tel:${profile.contact_phone}`} className="text-bordeaux underline underline-offset-2">
                        {profile.contact_phone}
                      </a>
                    </dd>
                  </div>
                )}
                {profile.contact_email && (
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <dt className="text-bordeaux-dim shrink-0">E-mail</dt>
                    <dd>
                      <a href={`mailto:${profile.contact_email}`} className="text-bordeaux underline underline-offset-2">
                        {profile.contact_email}
                      </a>
                    </dd>
                  </div>
                )}
              </dl>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="text-xs text-bordeaux underline underline-offset-2 hover:text-bordeaux"
              >
                Редактировать карточку
              </button>
            </>
          ) : (
            <>
              <p className="text-xs text-bordeaux-dim mb-3">Карточка ещё не создана — партнёр не заполнял реквизиты.</p>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="text-xs text-bordeaux underline underline-offset-2 hover:text-bordeaux"
              >
                Заполнить карточку
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Пустая «строка» для completion, когда карточки в базе ещё нет.
const EMPTY_ROW = {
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
};

function InfoRow({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="flex items-baseline justify-between gap-3 text-xs">
      <dt className="text-bordeaux-dim shrink-0">{label}</dt>
      <dd className="data-value text-bordeaux text-right wrap-anywhere">{value}</dd>
    </div>
  );
}
