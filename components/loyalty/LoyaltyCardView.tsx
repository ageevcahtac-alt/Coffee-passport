'use client';

import { useState } from 'react';
import { getCoffeeShopById } from '@/lib/data/coffeeShops';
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

export function LoyaltyCardView({ card }: { card: GuestHallCard }) {
  const [side, setSide] = useState(INITIAL_FLIP_SIDE);
  const flipped = side === 'back';
  const shop = getCoffeeShopById(card.shopId);
  const rank = card.effectiveRank;
  const rankColor = rank?.colorHex ?? '#8A5A5E';
  const next = card.nextRank;
  const remain = spendToNextRank(next, card.spend30d);
  const countdown = beansCountdown(card.beansExpireAt);
  const countdownWarn = Boolean(countdown && !countdown.expired && countdown.days <= BEANS_COUNTDOWN_WARN_DAYS);
  const ladder = card.ranks.length > 0 ? card.ranks : DEFAULT_HALL_RANKS;

  return (
    <div
      data-flipped={flipped}
      className="flip-card relative rounded-md border border-powder-line bg-surface"
    >
      {/* Оверлей-кнопка — сосед, а не родитель контента: у role=button все
          потомки презентационные, и таблица рангов/заголовки пропали бы из
          дерева доступности (Codex r1). Клик/тап по любому месту карты и
          Enter/Space работают нативно через <button>. */}
      <button
        type="button"
        onClick={() => setSide((current) => toggleFlipSide(current))}
        aria-expanded={flipped}
        aria-label={flipped ? 'Скрыть условия лояльности' : 'Показать условия лояльности'}
        className="absolute inset-0 z-10 rounded-md cursor-pointer"
      />
      <div className={`flip-card-inner${flipped ? ' is-flipped' : ''}`}>
        <div className="flip-card-face p-5" aria-hidden={flipped}>
          <div className="flex items-center gap-3 mb-4">
            <span
              className="w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-surface font-display text-sm"
              style={{ backgroundColor: shop?.brandColor ?? '#8A5A5E' }}
              aria-hidden="true"
            >
              {(shop?.name ?? card.shopId).charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-lg text-bordeaux leading-tight truncate">{shop?.name ?? card.shopId}</h3>
              {shop?.city && <p className="text-xs text-bordeaux-dim">{shop.city}</p>}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <p className="text-xs text-bordeaux-dim mb-1">Ваш статус</p>
              {rank ? (
                <p className="font-display text-lg leading-tight" style={{ color: rankColor }}>
                  {rank.rankName}
                  {card.isOrden && (
                    <span className="ml-2 text-xs align-middle rounded-full border border-coral text-bordeaux px-2 py-0.5">
                      🎖 орден
                    </span>
                  )}
                </p>
              ) : (
                <p className="text-sm text-bordeaux-dim">Пока без ранга</p>
              )}
            </div>
            {rank && rank.beansPercent > 0 && (
              <span
                className="rounded-full border text-xs px-3 py-1.5 shrink-0"
                style={{ borderColor: rankColor, color: rankColor }}
              >
                кэшбэк {rank.beansPercent}%
              </span>
            )}
          </div>

          {card.isOrden ? (
            <p className="mb-4 rounded-md border border-coral bg-surface px-3 py-2 text-xs text-bordeaux">
              Ранг закреплён орденом 🎖 — не скользит по тратам за 30 дней
            </p>
          ) : next ? (
            <div className="mb-4">
              <div className="flex items-baseline justify-between mb-1.5 text-xs">
                <span className="text-bordeaux-dim">До статуса «{next.rankName}» осталось</span>
                <span className="data-value text-bordeaux">{fmt(remain)} ₽</span>
              </div>
              <div className="h-1.5 rounded-full bg-powder-deep">
                <div
                  className="h-1.5 rounded-full"
                  style={{
                    width: `${Math.min(100, (card.spend30d / next.requiredSpend30d) * 100)}%`,
                    backgroundColor: rankColor,
                  }}
                />
              </div>
              <p className="text-[11px] text-bordeaux-dim mt-1.5">
                Траты за 30 дней: {fmt(card.spend30d)} ₽ из {fmt(next.requiredSpend30d)} ₽
              </p>
            </div>
          ) : rank ? (
            <p className="text-xs text-bordeaux-dim mb-4">Максимальный ранг 🏆</p>
          ) : null}

          <div className="pt-3 border-t border-powder-line grid grid-cols-2 gap-2">
            <div className="rounded-md bg-powder/70 px-3 py-2.5">
              <p className="text-[11px] text-bordeaux-dim mb-0.5">Зёрна</p>
              <p className="data-value text-bordeaux">
                {fmt(card.beansBalance)}
                {countdown && !countdown.expired && (
                  <span className={`block text-[11px] text-right ${countdownWarn ? 'text-umber' : 'text-bordeaux-dim'}`}>
                    {countdownWarn && '⏳ '}сгорят через {countdown.days} {pluralizeDays(countdown.days)}
                  </span>
                )}
                {countdown?.expired && <span className="block text-[11px] text-bordeaux-dim">зёрна сгорели</span>}
              </p>
            </div>
            {card.card && (
              <div className="rounded-md border border-coral bg-coral-light/10 px-3 py-2.5">
                <p className="text-[11px] text-umber mb-0.5">💳 Баланс карты</p>
                <p className="data-value text-bordeaux">{fmt(card.card.balance)} ₽</p>
                <p className="text-[10px] text-bordeaux-dim mt-0.5 leading-tight">не сгорает · оплата на кассе по QR</p>
              </div>
            )}
          </div>

          <p className="mt-3 text-center text-[11px] text-bordeaux-mute">Условия и ранги — нажмите на карту ↻</p>
        </div>

        <div className="flip-card-face flip-card-back rounded-md bg-surface p-5" aria-hidden={!flipped}>
          <div className="flex items-baseline justify-between gap-2 mb-3">
            <h3 className="font-display text-lg text-bordeaux leading-tight">Условия лояльности</h3>
            <span className="text-[11px] text-bordeaux-mute shrink-0">{shop?.name ?? card.shopId}</span>
          </div>

          <div className="flex flex-col gap-2.5 text-xs text-bordeaux">
            <div>
              <p className="font-medium mb-0.5">Как копить зёрна</p>
              <ul className="list-disc pl-4 flex flex-col gap-0.5 text-bordeaux-dim">
                <li>
                  Кэшбэк {rank ? `${rank.beansPercent}%` : 'по рангу'} с каждого чека — начисляется на денежную часть чека.
                </li>
                <li>+{WELCOME_BEANS} зёрен за первый чек в этой кофейне.</li>
                <li>Зёрна живут {BEANS_EXPIRY_DAYS} дней с последней покупки.</li>
              </ul>
            </div>
            <div>
              <p className="font-medium mb-0.5">Как списать</p>
              <p className="text-bordeaux-dim">
                1 зерно = 1 ₽. Зёрнами можно оплатить до {MAX_BEANS_SHARE_PERCENT}% чека — остаток картой-депозитом или наличными.
              </p>
            </div>
          </div>

          <p className="section-label mt-4 mb-2">Ранги за 30 дней</p>
          <table className="w-full text-xs text-bordeaux">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wider text-bordeaux-dim border-b border-powder-line">
                <th scope="col" className="pb-1 font-normal">Ранг</th>
                <th scope="col" className="pb-1 font-normal text-right">Траты</th>
                <th scope="col" className="pb-1 font-normal text-right">Кэшбэк</th>
              </tr>
            </thead>
            <tbody>
              {ladder.map((item) => {
                const current = item.rankName === rank?.rankName;
                return (
                  <tr
                    key={`${item.rankOrder}-${item.rankName}`}
                    aria-current={current ? 'true' : undefined}
                    className={`border-b border-powder-line/60 last:border-0 ${current ? 'bg-powder-deep/60 font-medium' : ''}`}
                  >
                    <td className="py-1 pr-2">
                      <span className="flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.colorHex }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.rankName}</span>
                        {current && <span className="text-[10px] text-bordeaux-dim shrink-0">· ваш</span>}
                      </span>
                    </td>
                    <td className="py-1 text-right data-value whitespace-nowrap">от {fmt(item.requiredSpend30d)} ₽</td>
                    <td className="py-1 pl-2 text-right data-value whitespace-nowrap">{item.beansPercent}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <p className="mt-3 text-center text-[11px] text-bordeaux-mute">Нажмите, чтобы вернуться к балансу ↺</p>
        </div>
      </div>
    </div>
  );
}
