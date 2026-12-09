import { getCoffeeShopById } from '@/lib/data/coffeeShops';
import {
  beansCountdown,
  pluralizeDays,
  spendToNextRank,
  type GuestHallCard,
} from '@/lib/types/loyalty';

// За сколько дней до сгорания зёрен показывать таймер предупреждением,
// а не нейтральной подписью.
const BEANS_COUNTDOWN_WARN_DAYS = 14;

export function LoyaltyCardView({ card }: { card: GuestHallCard }) {
  const shop = getCoffeeShopById(card.shopId);
  const rank = card.effectiveRank;
  const rankColor = rank?.colorHex ?? '#8A5A5E';
  const next = card.nextRank;
  const remain = spendToNextRank(next, card.spend30d);
  const countdown = beansCountdown(card.beansExpireAt);
  const countdownWarn = Boolean(countdown && !countdown.expired && countdown.days <= BEANS_COUNTDOWN_WARN_DAYS);

  return (
    <div className="rounded-md border border-powder-line bg-surface p-5">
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
            <span className="data-value text-bordeaux">{remain.toLocaleString('ru-RU')} ₽</span>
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
            Траты за 30 дней: {card.spend30d.toLocaleString('ru-RU')} ₽ из {next.requiredSpend30d.toLocaleString('ru-RU')} ₽
          </p>
        </div>
      ) : rank ? (
        <p className="text-xs text-bordeaux-dim mb-4">Максимальный ранг 🏆</p>
      ) : null}

      <div className="pt-3 border-t border-powder-line grid grid-cols-2 gap-2">
        <div className="rounded-md bg-powder/70 px-3 py-2.5">
          <p className="text-[11px] text-bordeaux-dim mb-0.5">Зёрна</p>
          <p className="data-value text-bordeaux">
            {card.beansBalance.toLocaleString('ru-RU')}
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
            <p className="data-value text-bordeaux">{card.card.balance.toLocaleString('ru-RU')} ₽</p>
            <p className="text-[10px] text-bordeaux-dim mt-0.5 leading-tight">не сгорает · оплата на кассе по QR</p>
          </div>
        )}
      </div>
    </div>
  );
}
