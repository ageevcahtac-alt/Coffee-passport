'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { buildGuestQrPayload } from '@/lib/utils/guestQr';

// Full-screen display of the guest's own loyalty QR — shown to a barista's
// scanner (see components/loyalty/BaristaLoyaltyPanel.tsx). Encodes just
// buildGuestQrPayload(guestId); no shop-specific content, since the same
// code works at every partner coffee shop. Рядом с QR — постоянный
// 5-значный код гостя (0051): человекочитаемый фолбэк, если камера не
// считала QR. Длинная UUID-строка из-под QR убрана (задача 3): гостю она
// не нужна, бариста работает с QR или 5 цифрами.
export function GuestQrModal({
  guestId,
  guestCode,
  onClose,
}: {
  guestId: string;
  guestCode?: string | null;
  onClose: () => void;
}) {
  const [qrUrl, setQrUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(buildGuestQrPayload(guestId), {
      width: 360,
      margin: 2,
      color: { dark: '#722F37', light: '#F7EDE8' },
    }).then((url) => {
      if (!cancelled) setQrUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [guestId]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-bordeaux/60 px-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Мой QR-код лояльности"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-xs rounded-md bg-surface p-6 text-center"
      >
        <p className="section-label mb-5 justify-center">Покажите бариста</p>
        <div className="w-full aspect-square rounded-md border border-powder-line bg-powder flex items-center justify-center overflow-hidden mb-5">
          {qrUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- small client-generated data URL, not a Next-optimizable asset
            <img src={qrUrl} alt="QR-код для сканирования бариста" className="w-full h-full object-contain p-4" />
          ) : (
            <p className="text-xs text-bordeaux-dim">Готовим код…</p>
          )}
        </div>
        {guestCode ? (
          <div className="mb-5">
            <p className="text-[11px] text-bordeaux-dim mb-1">Ваш код для бариста</p>
            <p className="data-value text-3xl tracking-[0.3em] text-bordeaux select-all">{guestCode}</p>
          </div>
        ) : (
          <p className="text-[11px] text-bordeaux-dim mb-5">
            Персональный код не выдан — покажите QR или обратитесь к нам через «Обратная связь».
          </p>
        )}
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center justify-center w-full rounded-md bg-bordeaux
                     text-surface font-body font-medium text-sm px-6 py-3.5
                     hover:bg-bordeaux-deep transition-colors"
        >
          Готово
        </button>
      </div>
    </div>
  );
}
