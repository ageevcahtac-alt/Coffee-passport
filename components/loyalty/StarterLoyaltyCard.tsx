'use client';

import { useEffect, useState } from 'react';
import { fetchStarterHallCard } from '@/lib/data/loyalty';
import {
  buildStarterHallCard,
  PILOT_LOYALTY_SHOP_ID,
  WELCOME_BEANS,
  type GuestHallCard,
} from '@/lib/types/loyalty';
import { LoyaltyCardView } from './LoyaltyCardView';

export const STARTER_PURCHASE_MOTIVATOR = `Сделай первую покупку — начислим ${WELCOME_BEANS} приветственных зёрен и сразу кэшбэк`;

// Карта лояльности нового гостя до первого начисления: лицо с 0 зёрен и рангом
// «Первый глоток» доступно сразу (на DEFAULT_HALL_RANKS), затем подтягивает
// живую лестницу shop_ranks пилотной кофейни. Переворот работает как у обычной.
export function StarterLoyaltyCard({ userId }: { userId?: string | null }) {
  const [card, setCard] = useState<GuestHallCard>(() => buildStarterHallCard(PILOT_LOYALTY_SHOP_ID));

  useEffect(() => {
    let cancelled = false;
    fetchStarterHallCard().then((next) => {
      if (!cancelled) setCard(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <LoyaltyCardView card={card} userId={userId} />
      <p className="mt-3 text-base text-ink-dim">{STARTER_PURCHASE_MOTIVATOR}</p>
    </div>
  );
}
