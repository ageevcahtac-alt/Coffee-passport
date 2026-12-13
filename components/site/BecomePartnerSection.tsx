'use client';

import { useState } from 'react';
import { PartnerLeadModal } from './PartnerLeadModal';

export function BecomePartnerSection() {
  const [open, setOpen] = useState(false);

  return (
    <div id="partners" className="mt-10 pt-8 border-t border-powder-line text-center scroll-mt-4">
      <p className="font-display text-lg text-ink mb-2">Стать партнёром</p>
      <p className="text-ink-dim text-base max-w-sm mx-auto mb-5">
        Подключите свою кофейню или ростерию к платформе — оставьте заявку, и менеджер свяжется с
        вами.
      </p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center justify-center min-h-11 rounded-md border border-coral
                   text-ink font-body font-medium text-base px-6 py-3
                   hover:bg-coral-light/10 transition-colors"
      >
        Стать партнёром (Кофейня / Обжарщик)
      </button>

      {open && <PartnerLeadModal onClose={() => setOpen(false)} />}
    </div>
  );
}
