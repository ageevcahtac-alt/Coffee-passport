'use client';

import { useEffect, useState } from 'react';
import { getCoffeeShopById } from '@/lib/data/coffeeShops';
import {
  hasSeenLoyaltyFlip,
  LOYALTY_FLIP_SEEN_EVENT,
  markLoyaltyFlipSeen,
} from '@/lib/journey/loyaltyFlipSeenFlag';
import {
  beansCountdown,
  BEANS_EXPIRY_DAYS,
  DEFAULT_HALL_RANKS,
  INITIAL_FLIP_SIDE,
  MAX_BEANS_SHARE_PERCENT,
  pluralizeDays,
  spendToNextRank,
  toggleFlipSide,
  WELCOME_BEANS,
  type GuestHallCard,
} from '@/lib/types/loyalty';

// За сколько дней до сгорания зёрен показывать таймер предупреждением,
// а не нейтральной подписью.
const BEANS_COUNTDOWN_WARN_DAYS = 14;

const fmt = (value: number) => value.toLocaleString('ru-RU');

export function LoyaltyCardView({ card, userId }: { card: GuestHallCard; userId?: string | null }) {
  const [side, setSide] = useState(INITIAL_FLIP_SIDE);
  // Читаем localStorage только после монтирования: SSR/первый кадр без хинта,
  // поэтому нет ни расхождения гидрации, ни вспышки хинта у вернувшегося гостя.
  const [showTapHint, setShowTapHint] = useState(false);
  const flipped = side === 'back';
  const shop = getCoffeeShopById(card.shopId);
  const rank = card.effectiveRank;
  const rankColor = rank?.colorHex ?? '#8A7A6C';
  const next = card.nextRank;
  const remain = spendToNextRank(next, card.spend30d);
  const countdown = beansCountdown(card.beansExpireAt);
  const countdownWarn = Boolean(countdown && !countdown.expired && countdown.days <= BEANS_COUNTDOWN_WARN_DAYS);
  const ladder = card.ranks.length > 0 ? card.ranks : DEFAULT_HALL_RANKS;

  useEffect(() => {
    const syncHint = () => setShowTapHint(!hasSeenLoyaltyFlip(userId));
    syncHint();
    window.addEventListener(LOYALTY_FLIP_SEEN_EVENT, syncHint);
    return () => window.removeEventListener(LOYALTY_FLIP_SEEN_EVENT, syncHint);
  }, [userId]);

  function handleFlip() {
    if (!flipped) {
      markLoyaltyFlipSeen(userId);
      setShowTapHint(false);
    }
    setSide((current) => toggleFlipSide(current));
  }

  return (
    <div
      data-flipped={flipped}
      className="flip-card relative rounded-md border border-powder-line bg-surface"
    >
      {/* Оверлей-кнопка — сосед, а не родитель контента: у role=button все
          потомки презентационные, и таблица рангов/заголовки пропали бы из
          дерева доступности (Codex r1). Клик/тап по любому месту карты и
          Enter/Space работают нативно через <button>. Хинт под кнопкой (z-10)
          и pointer-events: none — тап по темперу тоже переворачивает карту. */}
      <button
        type="button"
        onClick={handleFlip}
        aria-expanded={flipped}
        aria-label={flipped ? 'Скрыть условия лояльности' : 'Показать условия лояльности'}
        className="absolute inset-0 z-10 rounded-md cursor-pointer"
      />
      <div className={`flip-card-inner${flipped ? ' is-flipped' : ''}`}>
        <div className="flip-card-face p-5" aria-hidden={flipped}>
          <div className="flex items-center gap-3 mb-4">
            <span
              className="w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-surface font-display text-sm"
              style={{ backgroundColor: shop?.brandColor ?? 'var(--color-turquoise)' }}
              aria-hidden="true"
            >
              {(shop?.name ?? card.shopId).charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-lg text-ink leading-tight truncate">{shop?.name ?? card.shopId}</h3>
              {shop?.city && <p className="text-xs text-ink-dim">{shop.city}</p>}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <p className="text-xs text-ink-dim mb-1">Ваш статус</p>
              {rank ? (
                <p className="font-display text-lg leading-tight" style={{ color: rankColor }}>
                  {rank.rankName}
                  {card.isOrden && (
                    <span className="ml-2 text-xs align-middle rounded-full border border-eucalyptus bg-pistachio-light text-ink px-2 py-0.5">
                      🎖 орден
                    </span>
                  )}
                </p>
              ) : (
                <p className="text-sm text-ink-dim">Пока без ранга</p>
              )}
            </div>
            {rank && rank.beansPercent > 0 && (
              <span className="rounded-full bg-lemon text-lemon-ink text-xs font-medium px-3 py-1.5 shrink-0">
                кэшбэк {rank.beansPercent}%
              </span>
            )}
          </div>

          {card.isOrden ? (
            <p className="mb-4 rounded-md border border-pistachio bg-pistachio-light px-3 py-2 text-xs text-ink">
              Ранг закреплён орденом 🎖 — не скользит по тратам за 30 дней
            </p>
          ) : next ? (
            <div className="mb-4">
              <div className="flex items-baseline justify-between mb-1.5 text-xs">
                <span className="text-ink-dim">До статуса «{next.rankName}» осталось</span>
                <span className="data-value text-ink">{fmt(remain)} ₽</span>
              </div>
              <div className="h-1.5 rounded-full bg-turquoise-soft">
                <div
                  className="h-1.5 rounded-full"
                  style={{
                    width: `${Math.min(100, (card.spend30d / next.requiredSpend30d) * 100)}%`,
                    backgroundColor: rankColor,
                  }}
                />
              </div>
              <p className="text-[11px] text-ink-dim mt-1.5">
                Траты за 30 дней: {fmt(card.spend30d)} ₽ из {fmt(next.requiredSpend30d)} ₽
              </p>
            </div>
          ) : rank ? (
            <p className="text-xs text-ink-dim mb-4">Максимальный ранг 🏆</p>
          ) : null}

          <div className="pt-3 border-t border-powder-line grid grid-cols-2 gap-2">
            <div className="rounded-md bg-lemon px-3 py-2.5">
              <p className="text-[11px] text-lemon-ink mb-0.5">Зёрна</p>
              <p className="data-value text-lemon-ink">
                {fmt(card.beansBalance)}
                {countdown && !countdown.expired && (
                  <span className={`block text-[11px] text-right ${countdownWarn ? 'text-umber font-medium' : 'text-lemon-ink'}`}>
                    {countdownWarn && '⏳ '}сгорят через {countdown.days} {pluralizeDays(countdown.days)}
                  </span>
                )}
                {countdown?.expired && <span className="block text-[11px] text-lemon-ink">зёрна сгорели</span>}
              </p>
            </div>
            {card.card && (
              <div className="rounded-md border border-turquoise/60 bg-turquoise-soft/60 px-3 py-2.5">
                <p className="text-[11px] text-turquoise-deep mb-0.5">💳 Баланс карты</p>
                <p className="data-value text-ink">{fmt(card.card.balance)} ₽</p>
                <p className="text-[10px] text-ink mt-0.5 leading-tight">не сгорает · оплата на кассе по QR</p>
              </div>
            )}
          </div>

          {showTapHint && (
            <div
              data-testid="loyalty-tap-hint"
              className="mt-4 flex items-center justify-between gap-3 rounded-md border border-turquoise/50 bg-turquoise-soft/70 px-3.5 py-2.5"
            >
              <p className="text-sm font-medium leading-snug text-ink">
                Нажми на карту — <span className="whitespace-nowrap">условия и ранги</span>
              </p>
              <TamperTapHint />
            </div>
          )}
        </div>

        <div className="flip-card-face flip-card-back rounded-md bg-turquoise-soft/80 p-5" aria-hidden={!flipped}>
          <div className="flex items-baseline justify-between gap-2 mb-3">
            <h3 className="font-display text-lg text-ink leading-tight">Условия лояльности</h3>
            <span className="text-[11px] text-ink shrink-0">{shop?.name ?? card.shopId}</span>
          </div>

          <div className="flex flex-col gap-2.5 text-xs text-ink">
            <div>
              <p className="font-medium mb-0.5">Как копить зёрна</p>
              <ul className="list-disc pl-4 flex flex-col gap-0.5 text-ink">
                <li>
                  Кэшбэк {rank ? `${rank.beansPercent}%` : 'по рангу'} с каждого чека — начисляется на денежную часть чека.
                </li>
                <li>+{WELCOME_BEANS} зёрен за первый чек в этой кофейне.</li>
                <li>Зёрна живут {BEANS_EXPIRY_DAYS} дней с последней покупки.</li>
              </ul>
            </div>
            <div>
              <p className="font-medium mb-0.5">Как списать</p>
              <p className="text-ink">
                1 зерно = 1 ₽. Зёрнами можно оплатить до {MAX_BEANS_SHARE_PERCENT}% чека — остаток картой-депозитом или наличными.
              </p>
            </div>
          </div>

          <p className="section-label mt-4 mb-2">Ранги за 30 дней</p>
          {/* table-fixed: колонки строго фиксированы, заголовки «Кэшбэк»/«Траты»
              не слипаются на 390px, а названия рангов переносятся в две строки
              вместо обрезки многоточием. Порядок — РАНГ | КЭШБЭК % | ТРАТЫ:
              сначала главное для гостя. */}
          <table className="w-full table-fixed text-xs text-ink">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wider text-ink border-b border-turquoise/50">
                <th scope="col" className="w-[46%] pb-1 pr-2 font-normal">Ранг</th>
                <th scope="col" className="w-16 pb-1 pl-2 font-normal text-right whitespace-nowrap">Кэшбэк</th>
                <th scope="col" className="pb-1 pl-3 font-normal text-right whitespace-nowrap">Траты</th>
              </tr>
            </thead>
            <tbody>
              {ladder.map((item) => {
                const current = item.rankName === rank?.rankName;
                return (
                  <tr
                    key={`${item.rankOrder}-${item.rankName}`}
                    aria-current={current ? 'true' : undefined}
                    className={`align-top border-b border-turquoise/30 last:border-0 ${current ? 'bg-lemon font-medium' : ''}`}
                  >
                    <td className="py-1 pr-2">
                      <span className="flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.colorHex }}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 leading-snug break-words">{item.rankName}</span>
                        {current && <span className="text-[10px] text-ink-dim shrink-0">· ваш</span>}
                      </span>
                    </td>
                    <td className="py-1 pl-2 text-right data-value whitespace-nowrap">{item.beansPercent}%</td>
                    <td className="py-1 pl-3 text-right data-value whitespace-nowrap">от {fmt(item.requiredSpend30d)} ₽</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <p className="mt-3 text-center text-[11px] text-ink">Нажмите, чтобы вернуться к балансу ↺</p>
        </div>
      </div>
    </div>
  );
}

// Декоративный «нажиматель» в форме кофейного темпера: прижимается к карте,
// от точки касания расходятся три концентрических кольца (стили — globals.css).
function TamperTapHint() {
  return (
    <span className="loyalty-tap-hint" aria-hidden="true">
      <svg viewBox="0 0 48 48" width="44" height="44" className="block">
        <ellipse className="loyalty-tap-ripple" cx="24" cy="35" rx="17" ry="9.5" />
        <ellipse className="loyalty-tap-ripple" cx="24" cy="35" rx="17" ry="9.5" style={{ animationDelay: '0.18s' }} />
        <ellipse className="loyalty-tap-ripple" cx="24" cy="35" rx="17" ry="9.5" style={{ animationDelay: '0.36s' }} />
        <g className="loyalty-tap-tamper">
          <path
            d="M15.5 23.5c0-4.6 3.6-7.8 8.5-7.8s8.5 3.2 8.5 7.8c0 2.1-2.2 3.1-8.5 3.1s-8.5-1-8.5-3.1Z"
            fill="var(--color-coral-cta)"
          />
          <path
            d="M18.6 20.4c1-1.7 2.9-2.6 5.4-2.6"
            fill="none"
            stroke="var(--color-coral-softer)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path d="M20.5 26.2 20 32.2h8l-.5-6Z" fill="var(--color-ink-dim)" />
          <path
            d="M11 34c0-1.7 26-1.7 26 0v2.3c0 2.5-26 2.5-26 0Z"
            fill="var(--color-ink)"
          />
          <ellipse cx="24" cy="34" rx="13" ry="2.5" fill="var(--color-ink-mute)" />
        </g>
      </svg>
    </span>
  );
}
