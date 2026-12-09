'use client';

import { useState } from 'react';
import { LOT_MENU_STATUS_LABELS, type LotMenuStatus } from '@/lib/types/coffee';
import { CountdownTimer } from '@/components/coffee/CountdownTimer';

const STATUSES: LotMenuStatus[] = ['new', 'active', 'discontinuing'];

const ACCENT_CLASSES: Record<LotMenuStatus, string> = {
  new: 'border-pistachio bg-pistachio-light text-pistachio-deep',
  active: 'border-bordeaux-dim bg-powder text-bordeaux',
  discontinuing: 'border-terracotta bg-terracotta/10 text-terracotta',
};

const fieldClasses =
  'rounded-md border border-powder-line bg-surface px-3 py-2 text-sm ' +
  'text-bordeaux focus:border-bordeaux';

function addDays(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

// The cafe-side lifecycle selector — "Новинка / Активен / Выводим" — plus,
// once "Выводим" is picked, the removal-timeframe sub-picker the spec asks
// for (1 неделя / 1 месяц / 2 месяца / конкретная дата и время), computing
// scheduled_removal_at from whichever preset (or custom date+time) the
// cafe chooses. Only meaningful while the lot's "В меню кофейни" toggle is
// on (see lib/data/cafeMenuStore.ts's isActive/status split), so callers
// render this only in that state.
export function LotStatusControl({
  value,
  scheduledRemovalAt,
  onChange,
}: {
  value: LotMenuStatus;
  scheduledRemovalAt: string | null;
  onChange: (status: LotMenuStatus, scheduledRemovalAt: string | null) => void;
}) {
  // Local-only draft for the custom date+time input — only committed via
  // onChange once the cafe clicks "Применить дату", same "don't fire on
  // every keystroke" restraint as the rest of this app's forms.
  const [customDateTime, setCustomDateTime] = useState('');

  function selectStatus(status: LotMenuStatus) {
    if (status !== 'discontinuing') {
      onChange(status, null);
      return;
    }
    // Picking "Выводим" fresh (wasn't already discontinuing) defaults to
    // the 1-week preset rather than leaving scheduled_removal_at empty —
    // the control always needs SOME target for the countdown to have
    // anything to show.
    onChange('discontinuing', scheduledRemovalAt ?? addDays(7));
  }

  return (
    <div>
      <div role="radiogroup" aria-label="Статус лота в меню" className="grid grid-cols-3 gap-2">
        {STATUSES.map((status) => {
          const checked = value === status;
          return (
            <label
              key={status}
              className={`flex items-center justify-center text-center rounded-md border
                          px-2 py-2.5 text-xs cursor-pointer transition-colors
                          ${checked ? ACCENT_CLASSES[status] + ' font-medium' : 'border-powder-line bg-surface text-bordeaux-dim'}`}
            >
              <input
                type="radio"
                name="lot-menu-status"
                value={status}
                checked={checked}
                onChange={() => selectStatus(status)}
                className="sr-only"
              />
              {LOT_MENU_STATUS_LABELS[status]}
            </label>
          );
        })}
      </div>

      {value === 'discontinuing' && (
        <div className="mt-3 rounded-md border border-terracotta/40 bg-terracotta/5 p-3">
          <p className="text-xs text-bordeaux-dim mb-2">Когда убрать лот из меню?</p>
          <div className="flex flex-wrap gap-2 mb-2">
            <PresetButton label="Через неделю" onClick={() => onChange('discontinuing', addDays(7))} />
            <PresetButton label="Через месяц" onClick={() => onChange('discontinuing', addDays(30))} />
            <PresetButton label="Через 2 месяца" onClick={() => onChange('discontinuing', addDays(60))} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="datetime-local"
              value={customDateTime}
              min={new Date().toISOString().slice(0, 16)}
              onChange={(event) => setCustomDateTime(event.target.value)}
              className={fieldClasses}
            />
            <button
              type="button"
              disabled={!customDateTime}
              onClick={() => onChange('discontinuing', new Date(customDateTime).toISOString())}
              className="text-xs text-bordeaux underline underline-offset-2 hover:text-bordeaux
                         disabled:opacity-40 disabled:pointer-events-none"
            >
              Применить дату и время
            </button>
          </div>
          {scheduledRemovalAt && (
            <div className="mt-2">
              <CountdownTimer targetDate={scheduledRemovalAt} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PresetButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full border border-powder-line bg-surface px-3 py-1.5 text-xs
                 text-bordeaux hover:border-terracotta hover:text-terracotta transition-colors"
    >
      {label}
    </button>
  );
}
