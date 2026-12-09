'use client';

import { useEffect } from 'react';
import { SENSORY_TAGS, type CuppingRecord } from '@/lib/types/coffee';
import { formatDate } from '@/lib/utils/date';

export function CuppingDetailModal({
  record,
  onClose,
  onDelete,
}: {
  record: CuppingRecord;
  onClose: () => void;
  onDelete?: () => void;
}) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const origin = [record.originRegion, record.originCountry].filter(Boolean).join(', ');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-bordeaux/40"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${record.beanName} — детали каппинга`}
        onClick={(event) => event.stopPropagation()}
        className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-md sm:rounded-md
                   bg-surface p-6"
      >
        <div className="flex items-start justify-between gap-4 mb-1">
          <div>
            <h2 className="font-display text-2xl text-bordeaux leading-tight">{record.beanName}</h2>
            {record.roasterName && (
              <p className="text-xs uppercase tracking-widest2 text-bordeaux-dim mt-1">{record.roasterName}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="text-bordeaux-dim text-2xl leading-none px-1 shrink-0"
          >
            ×
          </button>
        </div>

        <p className="text-xs text-bordeaux-mute mb-6">
          {formatDate(record.cuppingDate)}
          {record.location && ` · ${record.location}`}
        </p>

        {origin && (
          <div className="mb-6">
            <p className="section-label mb-2">Происхождение</p>
            <p className="text-sm text-bordeaux">{origin}</p>
          </div>
        )}

        <p className="section-label mb-3">Характеристики</p>
        <div className="flex flex-col gap-2 mb-6">
          {[
            { label: 'Кислотность', value: record.acidity },
            { label: 'Тело / Плотность', value: record.body },
            { label: 'Яркость', value: record.brightness },
          ].map(({ label, value }) => (
            <div key={label} className="flex items-center justify-between text-sm">
              <span className="text-bordeaux">{label}</span>
              <span className="data-value text-bordeaux">{value}/5</span>
            </div>
          ))}
        </div>

        {record.sensoryTags.length > 0 && (
          <>
            <p className="section-label mb-3">Аромат / Вкус</p>
            <ul className="flex flex-col gap-1.5 mb-6">
              {record.sensoryTags.map((tagId) => {
                const tag = SENSORY_TAGS.find((candidate) => candidate.id === tagId);
                const subs = record.subDescriptors[tagId];
                return (
                  <li key={tagId} className="text-sm text-bordeaux">
                    {tag?.label ?? tagId}
                    {subs && subs.length > 0 && <span className="text-bordeaux-dim"> ({subs.join(', ')})</span>}
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {record.liked && (
          <div className="mb-4">
            <p className="section-label mb-2">Понравилось</p>
            <p className="text-sm text-bordeaux">{record.liked}</p>
          </div>
        )}

        {record.disliked && (
          <div className="mb-4">
            <p className="section-label mb-2">Не понравилось</p>
            <p className="text-sm text-bordeaux">{record.disliked}</p>
          </div>
        )}

        {record.notes && (
          <div className="mb-6">
            <p className="section-label mb-2">Заметки</p>
            <p className="text-sm text-bordeaux">{record.notes}</p>
          </div>
        )}

        <div className="flex items-center justify-between gap-4 pt-2 border-t border-powder-line">
          <div>
            <p className="text-xs text-bordeaux-dim">Финальная оценка</p>
            <p className="data-value text-2xl text-bordeaux">{record.finalScore.toFixed(2)}</p>
          </div>
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              className="text-xs text-bordeaux-dim underline underline-offset-2 hover:text-bordeaux"
            >
              Удалить запись
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
