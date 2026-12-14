// Loyalty — stage 1, контур «Зал» (ранги v2 + зёрна + карта-депозит + орден).
// App-level (camelCase) mirror of supabase/migrations/0039_loyalty_stage1_hall.sql,
// которая пересобрала модуль 0012 (0012-подписки и loyalty_transactions
// удалены; старые RPC loyalty_sell_subscription/loyalty_redeem — тоже).
// Как и раньше: модуль целиком Supabase-backed, без localStorage-фолбэка —
// баланс/ранг — shared server-authoritative state. See lib/data/loyalty.ts.

export const HALL_CIRCUIT = 'hall';

// Пилотная кофейня контура «Зал»: её стартовую карту (0 зёрен, ранг с порога 0)
// видит новый гость до первого визита.
export const PILOT_LOYALTY_SHOP_ID = 'shop-xo-vsevolozhsk';

// Покупка/пополнение карты-депозита — фиксированные номиналы кофейни.
export const CARD_NOMINALS = [1000, 1500, 3000, 5000] as const;

// Правила из брифа владельца — одно место, отсюда читают UI и подписи.
export const RANK_WINDOW_DAYS = 30;
export const BEANS_EXPIRY_DAYS = 60;
export const WELCOME_BEANS = 300;
export const MAX_BEANS_SHARE_PERCENT = 50;

export type FlipSide = 'front' | 'back';
export const INITIAL_FLIP_SIDE: FlipSide = 'front';

export function toggleFlipSide(side: FlipSide): FlipSide {
  return side === 'front' ? 'back' : 'front';
}

// История операций в ЛК: на экране — HISTORY_PREVIEW_COUNT последних строк,
// полный список — по кнопке «Посмотреть все чеки»; показываем операции
// не старше HISTORY_WINDOW_MONTHS месяцев (данные в базе не удаляются —
// только выборка; рангу нужны 30 дней, зёрнам 60 — окно безопасно).
export const HISTORY_PREVIEW_COUNT = 3;
export const HISTORY_WINDOW_MONTHS = 6;

export interface ShopRank {
  id: string;
  shopId: string;
  circuit: string;
  rankName: string;
  rankOrder: number;
  // Цвет ранга по шкале обжарки — им красятся значок, прогресс-бар и акценты.
  colorHex: string;
  // Кэшбэк зёрнами на чек, % (1 зерно = 1 ₽).
  beansPercent: number;
  // Порог — сумма трат за скользящие RANK_WINDOW_DAYS дней.
  requiredSpend30d: number;
}

// Каноническая лестница контура «Зал» (сид 0040 + ренейм 0044; пастельная
// шкала «Палитры v2» #C3D6B4 → #E4695E — фолбэк в коде, продовые color_hex
// выравнивает миграция 0057). Основной источник в UI — card.ranks из shop_ranks;
// эта константа — фолбэк для оборота карты, если справочник рангов не прочитался.
export const DEFAULT_HALL_RANKS: ReadonlyArray<
  Pick<ShopRank, 'rankName' | 'rankOrder' | 'colorHex' | 'beansPercent' | 'requiredSpend30d'>
> = [
  { rankName: 'Первый глоток', rankOrder: 0, colorHex: '#C3D6B4', beansPercent: 2, requiredSpend30d: 0 },
  { rankName: 'Любитель', rankOrder: 1, colorHex: '#A8C3A0', beansPercent: 3, requiredSpend30d: 1000 },
  { rankName: 'Дегустатор', rankOrder: 2, colorHex: '#8FB08B', beansPercent: 4, requiredSpend30d: 2000 },
  { rankName: 'Ценитель', rankOrder: 3, colorHex: '#7FC9C2', beansPercent: 5, requiredSpend30d: 3000 },
  { rankName: 'Знаток', rankOrder: 4, colorHex: '#5FBDB6', beansPercent: 6, requiredSpend30d: 5000 },
  { rankName: 'Кофейный энтузиаст', rankOrder: 5, colorHex: '#EE9B8E', beansPercent: 8, requiredSpend30d: 8000 },
  { rankName: 'Хранитель вкуса', rankOrder: 6, colorHex: '#E4695E', beansPercent: 10, requiredSpend30d: 10000 },
];

export interface GuestShopStatus {
  id: string;
  guestId: string;
  shopId: string;
  // Кэш ранга на момент последнего чека (мгновенное повышение). Effective-ранг
  // read-time может быть ниже — его отдаёт RPC loyalty_effective_rank_id.
  currentRankId: string | null;
  // Орден: ручное назначение ранга из кабинета кофейни.
  ordenRankId: string | null;
  ordenPinned: boolean;
  lastPurchaseAt: string | null;
}

// Карта-депозит: одна на пару (гость, кофейня); баланс не сгорает никогда.
export interface DepositCard {
  id: string;
  guestId: string;
  shopId: string;
  balance: number;
  createdAt: string;
  updatedAt: string;
}

export type BeansReason = 'welcome' | 'earn' | 'redeem';

export interface BeansEntry {
  id: string;
  guestId: string;
  shopId: string;
  delta: number;
  reason: BeansReason;
  consumptionId: string | null;
  createdAt: string;
}

// Потребление (чек): любой состав оплаты (наличные/зёрна/карта) — это чек;
// полный gross идёт в прогресс ранга и в базу кэшбэка.
export interface Consumption {
  id: string;
  guestId: string;
  shopId: string;
  baristaId: string | null;
  rankId: string | null;
  grossAmount: number;
  beansRedeemed: number;
  cardAmount: number;
  cashAmount: number;
  beansEarned: number;
  welcomeGranted: number;
  createdAt: string;
}

export type CardLedgerReason = 'topup' | 'spend';

export interface DepositCardLedgerEntry {
  id: string;
  cardId: string;
  delta: number;
  reason: CardLedgerReason;
  consumptionId: string | null;
  createdAt: string;
}

// Строка истории операций в ЛК гостя — склеена из журналов.
export interface LoyaltyHistoryItem {
  id: string;
  at: string;
  kind: 'consumption' | 'beans' | 'card';
  label: string;
  detail: string;
  shopId: string;
}

// Одна гостевая карточка кофейни — всё, что страница «Лояльность» рендерит
// для одного контура «Зал», pre-joined, чтобы UI не ходил across tables сам.
export interface GuestHallCard {
  shopId: string;
  status: GuestShopStatus | null;
  effectiveRank: ShopRank | null;
  ordenRank: ShopRank | null;
  isOrden: boolean;
  ranks: ShopRank[];
  nextRank: ShopRank | null;
  spend30d: number;
  beansBalance: number;
  beansExpireAt: string | null;
  card: DepositCard | null;
}

// Следующий ранг лестницы по тратам за 30 дней — null на вершине.
export function nextRankAbove(ranks: ShopRank[], spend30d: number): ShopRank | null {
  const above = ranks
    .filter((rank) => rank.requiredSpend30d > spend30d)
    .sort((a, b) => a.rankOrder - b.rankOrder);
  return above[0] ?? null;
}

// Остаток трат до следующего ранга (0 — порог достигнут/рангов нет).
export function spendToNextRank(nextRank: ShopRank | null, spend30d: number): number {
  if (!nextRank) return 0;
  return Math.max(0, nextRank.requiredSpend30d - spend30d);
}

// Пред-покупочная карта нового гостя: 0 зёрен, 0 ₽ трат за 30 дней, ранг с
// rank_order 0 («Первый глоток», 2%). Если справочник shop_ranks недоступен,
// лестница собирается из DEFAULT_HALL_RANKS, чтобы карта и оборот работали сразу.
export function buildStarterHallCard(shopId: string, ranks: ShopRank[] = []): GuestHallCard {
  const fallbackLadder: ShopRank[] = DEFAULT_HALL_RANKS.map((rank) => ({
    ...rank,
    id: `default-hall-${rank.rankOrder}`,
    shopId,
    circuit: HALL_CIRCUIT,
  }));
  const sorted = [...ranks].sort((a, b) => a.rankOrder - b.rankOrder);
  // Стартовый ранг — только нулевой порог (rank_order 0, 0 ₽). Если кофейня
  // удалила нулевой ранг, подставляем канонический «Первый глоток», чтобы он
  // не совпадал с nextRank и не дарил новичку повышенный статус (Codex r1).
  const dbStarter = sorted.find((rank) => rank.rankOrder === 0 && rank.requiredSpend30d <= 0);
  const starter = dbStarter ?? fallbackLadder[0];
  const upper = sorted.length > 0 ? sorted.filter((rank) => rank.rankOrder > 0) : fallbackLadder.slice(1);
  const ladder: ShopRank[] = [starter, ...upper];
  return {
    shopId,
    status: null,
    effectiveRank: starter,
    ordenRank: null,
    isOrden: false,
    ranks: ladder,
    nextRank: nextRankAbove(ladder, 0),
    spend30d: 0,
    beansBalance: 0,
    beansExpireAt: null,
    card: null,
  };
}

// Обратный отсчёт до сгорания зёрен (последнее начисление + 60 дней). Null —
// начислений не было (значит и живых зёрен нет).
export interface BeansCountdown {
  days: number;
  hours: number;
  expired: boolean;
}

export function beansCountdown(expireAt: string | null, now: Date = new Date()): BeansCountdown | null {
  if (!expireAt) return null;
  const ms = new Date(expireAt).getTime() - now.getTime();
  if (ms <= 0) return { days: 0, hours: 0, expired: true };
  return { days: Math.floor(ms / 86_400_000), hours: Math.floor((ms % 86_400_000) / 3_600_000), expired: false };
}

// Потолок зёрен на чек — половина (для превью у бариста до вызова RPC).
export function maxBeansForCheck(grossAmount: number): number {
  return Math.floor(grossAmount / 2);
}

// ── «Аномалии» (кабинет кофейни) ──────────────────────────────────────────
// Экран read-only прозрачности: запретов не вводим, владелец видит
// подозрительное глазами. Источник — тот же журнал loyalty_consumptions,
// что и у «Журнала чеков»; логику начислений здесь НЕТ — только выборки.
// Порог «чека выше нормы» — одна константа на весь экран (по умолчанию
// заметно выше среднего чека кофейни ~536 ₽).
export const ANOMALY_CHECK_THRESHOLD_RUBLES = 1500;
export const ANOMALY_TOP_GUESTS_LIMIT = 10;
export const ANOMALY_TALL_CHECKS_LIMIT = 50;
// Потолок выборки за месяц: больше — экран честно говорит, что данные окна
// неполные, а не молча режет (обе таблицы строятся из этих строк).
export const ANOMALY_FETCH_LIMIT = 1000;
// Скользящие окна — как у ранга (7/30 дней), не календарные.
export type AnomalyPeriod = 'week' | 'month';
export const ANOMALY_PERIOD_DAYS: Record<AnomalyPeriod, number> = { week: 7, month: 30 };

export interface TopCashbackGuest {
  guestId: string;
  // Кэшбэк за окно, зёрна (1 зерно = 1 ₽): только earn-процент с чека,
  // welcome-бонус сюда не входит — это не кэшбэк.
  earnedBeans: number;
  checksCount: number;
}

// Чеки внутри скользящего окна [now − days, now].
export function windowConsumptions(consumptions: Consumption[], days: number, now: Date = new Date()): Consumption[] {
  const sinceMs = now.getTime() - days * 86_400_000;
  return consumptions.filter((c) => new Date(c.createdAt).getTime() >= sinceMs);
}

// Топ гостей по начисленному кэшбэку за (уже оконченный) набор чеков.
// Порядок: по убыванию кэшбэка, при равенстве — по числу чеков.
export function topGuestsByCashback(
  consumptions: Consumption[],
  limit = ANOMALY_TOP_GUESTS_LIMIT,
): TopCashbackGuest[] {
  const byGuest = new Map<string, TopCashbackGuest>();
  for (const c of consumptions) {
    const entry = byGuest.get(c.guestId) ?? { guestId: c.guestId, earnedBeans: 0, checksCount: 0 };
    entry.earnedBeans += c.beansEarned;
    entry.checksCount += 1;
    byGuest.set(c.guestId, entry);
  }
  return [...byGuest.values()]
    .sort((a, b) => b.earnedBeans - a.earnedBeans || b.checksCount - a.checksCount)
    .slice(0, limit);
}

// Чеки строго выше порога (превышают — равный порогу не аномалия),
// по убыванию суммы, затем свежести; limit обрезает самое старое.
export function tallChecks(
  consumptions: Consumption[],
  threshold: number = ANOMALY_CHECK_THRESHOLD_RUBLES,
  limit: number = ANOMALY_TALL_CHECKS_LIMIT,
): Consumption[] {
  return consumptions
    .filter((c) => c.grossAmount > threshold)
    .sort(
      (a, b) =>
        b.grossAmount - a.grossAmount ||
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
    .slice(0, limit);
}

export function pluralizeDays(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'день';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'дня';
  return 'дней';
}

export function pluralizeBeans(count: number): string {
  const mod10 = Math.abs(count) % 10;
  const mod100 = Math.abs(count) % 100;
  if (mod10 === 1 && mod100 !== 11) return 'зерно';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'зёрна';
  return 'зёрен';
}

export interface BaristaReceipt {
  title: string;
  lines: string[];
}

// Экран результата в кабинете бариста после УСПЕШНОГО чека: карточка гостя
// закрывается, бариста видит «Начислено N зёрен» / «Списано N зёрен» и детали.
export function buildConsumeReceipt(
  consumption: Pick<
    Consumption,
    'grossAmount' | 'beansRedeemed' | 'cardAmount' | 'cashAmount' | 'beansEarned' | 'welcomeGranted'
  >,
  beansBalanceAfter: number
): BaristaReceipt {
  const fmt = (value: number) => value.toLocaleString('ru-RU');
  const earned = consumption.beansEarned + consumption.welcomeGranted;
  const redeemed = consumption.beansRedeemed;

  let title: string;
  if (redeemed > 0) {
    title = `Списано ${fmt(redeemed)} ${pluralizeBeans(redeemed)}`;
  } else if (earned > 0) {
    title = `Начислено ${fmt(earned)} ${pluralizeBeans(earned)}`;
  } else if (consumption.cardAmount > 0) {
    title = `Списано ${fmt(consumption.cardAmount)} ₽ с карты`;
  } else {
    title = 'Чек проведён';
  }

  const lines = [
    `Чек: ${fmt(consumption.grossAmount)} ₽`,
    consumption.cardAmount > 0 ? `С карты: −${fmt(consumption.cardAmount)} ₽` : null,
    redeemed > 0 ? `Оплачено зёрнами: −${fmt(redeemed)} ${pluralizeBeans(redeemed)}` : null,
    consumption.cashAmount > 0 ? `Доплата наличными: ${fmt(consumption.cashAmount)} ₽` : null,
    consumption.welcomeGranted > 0 ? `Приветственные зёрна: +${fmt(consumption.welcomeGranted)}` : null,
    consumption.beansEarned > 0 ? `Кэшбэк: +${fmt(consumption.beansEarned)} ${pluralizeBeans(consumption.beansEarned)}` : null,
    `Баланс зёрен: ${fmt(beansBalanceAfter)}`,
  ].filter((line): line is string => Boolean(line));

  return { title, lines };
}
