'use client';

import type {
  BeansLedgerRow,
  DepositCardLedgerRow,
  DepositCardRow,
  GuestShopStatusRow,
  LoyaltyConsumptionRow,
  ShopRankRow,
} from '@/lib/types/database';
import type {
  BeansEntry,
  Consumption,
  DepositCard,
  DepositCardLedgerEntry,
  GuestHallCard,
  GuestShopStatus,
  LoyaltyHistoryItem,
  ShopRank,
} from '@/lib/types/loyalty';
import {
  ANOMALY_FETCH_LIMIT,
  buildStarterHallCard,
  HALL_CIRCUIT,
  HISTORY_WINDOW_MONTHS,
  nextRankAbove,
  PILOT_LOYALTY_SHOP_ID,
} from '@/lib/types/loyalty';
import { getBrowserSupabaseClient } from '@/lib/supabase/browserClient';
import { generateId } from '@/lib/utils/id';

// Loyalty stage 1 (контур «Зал») — see supabase/migrations/0039_loyalty_stage1_hall.sql.
// Fully Supabase-backed (see lib/types/loyalty.ts's own header for why),
// so every function here is a thin, defensively-failing wrapper: a failed
// read returns an empty result rather than throwing (same "offline/RLS
// reject degrades to empty" idiom as fetchAnonymizedCheckins et al.), and
// every write returns { ok, error? } so the caller can show what went
// wrong instead of guessing from a thrown exception. Rank percent, beans
// clamps and welcome-bonus rules live ONLY in the RPC bodies — the client
// never recomputes them, it just renders what the server returns.

function rowToRank(row: ShopRankRow): ShopRank {
  return {
    id: row.id,
    shopId: row.shop_id,
    circuit: row.circuit,
    rankName: row.rank_name,
    rankOrder: row.rank_order,
    colorHex: row.color_hex,
    beansPercent: row.beans_percent,
    requiredSpend30d: row.required_spend_30d,
  };
}

function rowToStatus(row: GuestShopStatusRow): GuestShopStatus {
  return {
    id: row.id,
    guestId: row.guest_id,
    shopId: row.shop_id,
    currentRankId: row.current_rank_id,
    ordenRankId: row.orden_rank_id,
    ordenPinned: row.orden_pinned,
    lastPurchaseAt: row.last_purchase_at,
  };
}

function rowToCard(row: DepositCardRow): DepositCard {
  return {
    id: row.id,
    guestId: row.guest_id,
    shopId: row.shop_id,
    balance: row.balance,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToBeansEntry(row: BeansLedgerRow): BeansEntry {
  return {
    id: row.id,
    guestId: row.guest_id,
    shopId: row.shop_id,
    delta: row.delta,
    reason: row.reason,
    consumptionId: row.consumption_id,
    createdAt: row.created_at,
  };
}

function rowToConsumption(row: LoyaltyConsumptionRow): Consumption {
  return {
    id: row.id,
    guestId: row.guest_id,
    shopId: row.shop_id,
    baristaId: row.barista_id,
    rankId: row.rank_id,
    grossAmount: row.gross_amount,
    beansRedeemed: row.beans_redeemed,
    cardAmount: row.card_amount,
    cashAmount: row.cash_amount,
    beansEarned: row.beans_earned,
    welcomeGranted: row.welcome_granted,
    createdAt: row.created_at,
  };
}

function rowToCardLedger(row: DepositCardLedgerRow): DepositCardLedgerEntry {
  return {
    id: row.id,
    cardId: row.card_id,
    delta: row.delta,
    reason: row.reason,
    consumptionId: row.consumption_id,
    createdAt: row.created_at,
  };
}

// Профиль гостя для приветствия после скана QR — политика «staff read
// enthusiast display names» из 0012 (deliberately not scoped to a shop).
// Фильтр role='enthusiast' здесь намеренный: это staff-чтение чужой карты.
// Свой собственный профиль гость читает через fetchOwnProfile — у него НЕТ
// ролевого фильтра (иначе staff-аккаунт (владелец, бариста) сохранял бы имя,
// но никогда не читал его обратно — см. fetchOwnProfile).
export async function fetchGuestProfile(
  guestId: string
): Promise<{ id: string; displayName: string | null; email: string | null; favoriteDrink: string | null } | null> {
  try {
    const supabase = getBrowserSupabaseClient();
    const { data, error } = await supabase
      .from('profiles')
      .select('id, display_name, email, favorite_drink')
      .eq('id', guestId)
      .eq('role', 'enthusiast')
      .maybeSingle();
    if (error || !data) return null;
    return { id: data.id, displayName: data.display_name, email: data.email, favoriteDrink: data.favorite_drink };
  } catch {
    return null;
  }
}

// СВОЙ профиль для ЛК лояльности. RLS «user reads own profile» (0007) уже
// ограничивает выборку собственной строкой, поэтому ролевого фильтра нет —
// любая роль читает свой display_name/phone/city/favorite_drink обратно.
// Это и есть фикс бага «имя слетает после перезахода»: fetchGuestProfile с
// её role='enthusiast' для staff-аккаунта молча возвращала null.
// Контракт результата — дискриминированный union: ЛК обязан рендерить блок
// профиля ВСЕГДА, поэтому «не получилось» и «строки нет» — разные ветки,
// ошибка не глотается (console.error + понятный текст на экране), иначе
// пустой профиль неотличим от сбоя и блок целиком исчезает (баг пакета №3).
export interface OwnProfile {
  id: string;
  displayName: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  favoriteDrink: string | null;
  // Постоянный 5-значный код гостя (0051) — фолбэк к QR. Текст с ведущими
  // нулями; null, если код не выдан (staff-аккаунт — кодов не получают).
  guestCode: string | null;
}

export type OwnProfileResult =
  | { ok: true; profile: OwnProfile | null }
  | { ok: false; error: string };

export async function fetchOwnProfile(): Promise<OwnProfileResult> {
  try {
    const supabase = getBrowserSupabaseClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      console.error('[loyalty] fetchOwnProfile: сессия не определилась', userError?.message ?? '');
      return { ok: false, error: 'Сессия не определилась — войдите ещё раз.' };
    }
    const { data, error } = await supabase
      .from('profiles')
      .select('id, display_name, email, phone, city, favorite_drink, guest_code')
      .eq('id', user.id)
      .maybeSingle();
    if (error) {
      console.error('[loyalty] fetchOwnProfile:', error.message);
      return { ok: false, error: error.message };
    }
    // Строки нет (аккаунт без profiles — форма покажется пустой): не ошибка.
    if (!data) return { ok: true, profile: null };
    return {
      ok: true,
      profile: {
        id: data.id,
        displayName: data.display_name,
        email: data.email,
        phone: data.phone,
        city: data.city,
        favoriteDrink: data.favorite_drink,
        guestCode: data.guest_code,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Неизвестная ошибка';
    console.error('[loyalty] fetchOwnProfile:', message);
    return { ok: false, error: message };
  }
}

// Тот же staff-lookup, но по постоянному 5-значному коду гостя (0051) —
// ручной фолбэк, когда QR не считывается. Та же политика «staff read
// enthusiast display names» (0013) и тот же role-фильтр: по коду открывается
// ровно та же карточка (имя + любимый напиток), что и по QR. 5 цифр угадать
// можно, поэтому бариста сверяет личность голосом ДО любого списания
// (UI-поток BaristaLoyaltyPanel). Код сравнивается как текст, точное
// совпадение всех 5 символов (ведущие нули значимы).
export async function fetchGuestProfileByCode(
  code: string
): Promise<{ id: string; displayName: string | null; email: string | null; favoriteDrink: string | null } | null> {
  try {
    const supabase = getBrowserSupabaseClient();
    const { data, error } = await supabase
      .from('profiles')
      .select('id, display_name, email, favorite_drink')
      .eq('guest_code', code)
      .eq('role', 'enthusiast')
      .maybeSingle();
    if (error || !data) return null;
    return { id: data.id, displayName: data.display_name, email: data.email, favoriteDrink: data.favorite_drink };
  } catch {
    return null;
  }
}

// Batch guest-name lookup for the dashboard's registries — same "staff read
// enthusiast display names" RLS policy as fetchGuestProfile, for many ids.
// Чанкинг IN-запросов: сотни UUID одной строкой query могут не пролезть в
// лимит URL прокси (находка Codex, round 2 пакета №6) — рвём на пачки и
// склеиваем; упавший чанк просто даёт неполную карту, без исключения.
const PROFILE_IN_CHUNK = 100;

async function selectProfilesByIds(ids: string[], select: string): Promise<{ id: string }[]> {
  const uniqueIds = Array.from(new Set(ids));
  const rows: { id: string }[] = [];
  for (let i = 0; i < uniqueIds.length; i += PROFILE_IN_CHUNK) {
    try {
      const supabase = getBrowserSupabaseClient();
      const { data, error } = await supabase.from('profiles').select(select).in('id', uniqueIds.slice(i, i + PROFILE_IN_CHUNK));
      if (error || !data) continue;
      rows.push(...(data as unknown as { id: string }[]));
    } catch {
      /* чанк пропущен */
    }
  }
  return rows;
}

export async function fetchGuestDisplayNames(guestIds: string[]): Promise<Map<string, string>> {
  if (guestIds.length === 0) return new Map();
  const rows = (await selectProfilesByIds(guestIds, 'id, display_name')) as { id: string; display_name?: string | null }[];
  return new Map(rows.map((row) => [row.id, row.display_name ?? row.id.slice(0, 8)]));
}

// 5-значные коды гостей (0051) для экрана «Аномалии»: имя + код однозначно
// показывают, чей это аккаунт, без UUID. Код nullable (backfill 0051) —
// старым строкам может не быть кода, UI это терпит.
export async function fetchGuestCodes(guestIds: string[]): Promise<Map<string, string | null>> {
  if (guestIds.length === 0) return new Map();
  const rows = (await selectProfilesByIds(guestIds, 'id, guest_code')) as { id: string; guest_code?: string | null }[];
  return new Map(rows.map((row) => [row.id, row.guest_code ?? null]));
}

export interface OwnProfilePatch {
  displayName: string;
  phone: string;
  city: string;
  favoriteDrink: string;
}

// Сохранение мини-профиля гостя (задача 1.5): те же четыре колонки, что и в
// column-grant 0046/0048 — display_name, phone, city, favorite_drink. Пустые
// строки сохраняются как null. Источник истины — БД: после сохранения ЛК
// перечитывает профиль через fetchOwnProfile, так что введённое имя
// переживает перезаход, перелогин и смену устройства.
//
// Пакет №4, баг «профиль стирается после сохранения»: PostgREST на UPDATE,
// который RLS-политика/column-grant не пропустили, возвращает 200 с пустым
// телом — error=null при нуле затронутых строк. Поэтому запрос обязан
// заканчиваться .select('id').maybeSingle(): вернулось 0 строк = запись НЕ
// легла, и это честный сбой (ok:false + console.error), а не фальшивый
// «успех». Ensure-миграция 0048 детерминированно восстанавливает
// write-path (политика + grant) на любой базе.
export async function updateOwnProfile(patch: OwnProfilePatch): Promise<{ ok: boolean; error?: string }> {
  try {
    const supabase = getBrowserSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false, error: 'Не удалось определить аккаунт.' };
    const { data, error } = await supabase
      .from('profiles')
      .update({
        display_name: patch.displayName.trim() || null,
        phone: patch.phone.trim() || null,
        city: patch.city.trim() || null,
        favorite_drink: patch.favoriteDrink.trim() || null,
      })
      .eq('id', user.id)
      .select('id')
      .maybeSingle();
    if (error) {
      console.error('[loyalty] updateOwnProfile:', error.message);
      return { ok: false, error: error.message };
    }
    if (!data) {
      // RLS-фильтр отсёк свою же строку (политика/грант потерялись) или
      // строки profiles для аккаунта нет — UPDATE не изменил ни одной строки.
      const message =
        'Сервер не сохранил изменения — профиль не обновился. Обновите страницу и попробуйте ещё раз; если повторится, напишите нам через «Обратная связь».';
      console.error('[loyalty] updateOwnProfile: UPDATE не затронул строку (RLS/грант или отсутствие profiles-строки)');
      return { ok: false, error: message };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Неизвестная ошибка' };
  }
}

export async function fetchShopRanks(shopId: string, circuit: string = HALL_CIRCUIT): Promise<ShopRank[]> {
  try {
    const supabase = getBrowserSupabaseClient();
    const { data, error } = await supabase
      .from('shop_ranks')
      .select('*')
      .eq('shop_id', shopId)
      .eq('circuit', circuit)
      .order('rank_order', { ascending: true });
    if (error || !data) return [];
    return (data as ShopRankRow[]).map(rowToRank);
  } catch {
    return [];
  }
}

export async function saveShopRank(
  rank: Omit<ShopRank, 'id'> & { id?: string }
): Promise<{ ok: boolean; error?: string; rank?: ShopRank }> {
  try {
    const supabase = getBrowserSupabaseClient();
    const now = new Date().toISOString();
    const fields = {
      shop_id: rank.shopId,
      circuit: rank.circuit,
      rank_name: rank.rankName,
      rank_order: rank.rankOrder,
      color_hex: rank.colorHex,
      beans_percent: rank.beansPercent,
      required_spend_30d: rank.requiredSpend30d,
    };
    // .select().single() on both branches so a freshly-inserted rank comes
    // back with its stored id — without it, the client would hold a rank
    // with an empty id and re-save it as a second insert (a duplicate row)
    // the next time it's edited, instead of an update. created_at is only
    // ever set on insert — an update must never touch it.
    const { data, error } = rank.id
      ? await supabase.from('shop_ranks').update({ ...fields, updated_at: now }).eq('id', rank.id).select().single()
      : await supabase
          .from('shop_ranks')
          .insert({ ...fields, id: generateId(), created_at: now, updated_at: now })
          .select()
          .single();
    if (error || !data) return { ok: false, error: error?.message ?? 'Не удалось сохранить ранг.' };
    return { ok: true, rank: rowToRank(data as ShopRankRow) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Неизвестная ошибка' };
  }
}

export async function deleteShopRank(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const supabase = getBrowserSupabaseClient();
    const { error } = await supabase.from('shop_ranks').delete().eq('id', id);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Неизвестная ошибка' };
  }
}

// Read-time метрики одного гостя в одной кофейне — все три величины
// считает Postgres (loyalty_spend_30d / loyalty_beans_alive /
// loyalty_beans_expire_at / loyalty_effective_rank_id), клиент их не
// пересчитывает: это и есть read-time понижение ранга и сгорание зёрен.
async function fetchGuestMetrics(
  guestId: string,
  shopId: string
): Promise<{ spend30d: number; beansBalance: number; beansExpireAt: string | null; effectiveRankId: string | null }> {
  const empty = { spend30d: 0, beansBalance: 0, beansExpireAt: null, effectiveRankId: null as string | null };
  try {
    const supabase = getBrowserSupabaseClient();
    const [spendRes, beansRes, expireRes, rankRes] = await Promise.all([
      supabase.rpc('loyalty_spend_30d', { p_guest_id: guestId, p_shop_id: shopId }),
      supabase.rpc('loyalty_beans_alive', { p_guest_id: guestId, p_shop_id: shopId }),
      supabase.rpc('loyalty_beans_expire_at', { p_guest_id: guestId, p_shop_id: shopId }),
      supabase.rpc('loyalty_effective_rank_id', { p_guest_id: guestId, p_shop_id: shopId, p_circuit: HALL_CIRCUIT }),
    ]);
    return {
      spend30d: Number(spendRes.data ?? 0),
      beansBalance: Number(beansRes.data ?? 0),
      beansExpireAt: (expireRes.data as string | null) ?? null,
      effectiveRankId: (rankRes.data as string | null) ?? null,
    };
  } catch {
    return empty;
  }
}

// Barista's guest-lookup read after a QR scan: this shop's status + hall
// ladder + card + read-time метрики (effective-ранг, траты 30д, живые зёрна).
export async function fetchGuestShopContext(
  guestId: string,
  shopId: string
): Promise<{
  status: GuestShopStatus | null;
  ranks: ShopRank[];
  card: DepositCard | null;
  effectiveRank: ShopRank | null;
  spend30d: number;
  beansBalance: number;
  beansExpireAt: string | null;
}> {
  const empty = {
    status: null as GuestShopStatus | null,
    ranks: [] as ShopRank[],
    card: null as DepositCard | null,
    effectiveRank: null as ShopRank | null,
    spend30d: 0,
    beansBalance: 0,
    beansExpireAt: null as string | null,
  };
  try {
    const supabase = getBrowserSupabaseClient();
    const [statusRes, cardRes, metrics, ranks] = await Promise.all([
      supabase.from('guest_shop_statuses').select('*').eq('guest_id', guestId).eq('shop_id', shopId).maybeSingle(),
      supabase.from('deposit_cards').select('*').eq('guest_id', guestId).eq('shop_id', shopId).maybeSingle(),
      fetchGuestMetrics(guestId, shopId),
      fetchShopRanks(shopId),
    ]);
    return {
      status: statusRes.data ? rowToStatus(statusRes.data as GuestShopStatusRow) : null,
      ranks,
      card: cardRes.data ? rowToCard(cardRes.data as DepositCardRow) : null,
      effectiveRank: ranks.find((rank) => rank.id === metrics.effectiveRankId) ?? null,
      spend30d: metrics.spend30d,
      beansBalance: metrics.beansBalance,
      beansExpireAt: metrics.beansExpireAt,
    };
  } catch {
    return empty;
  }
}

// Покупка/пополнение карты-депозита. Никакого влияния на ранг и зёрна
// (правило живёт в теле RPC, см. миграцию 0039).
export async function purchaseCard(
  guestId: string,
  shopId: string,
  amount: number,
  idempotencyKey?: string
): Promise<{ ok: boolean; error?: string; card?: DepositCard; duplicate?: boolean; topupAmount?: number }> {
  try {
    const supabase = getBrowserSupabaseClient();
    const { data, error } = await supabase.rpc('loyalty_purchase_card', {
      p_guest_id: guestId,
      p_shop_id: shopId,
      p_amount: amount,
      p_idempotency_key: idempotencyKey ?? null,
    });
    if (error || !data) return { ok: false, error: error?.message ?? 'Не удалось продать карту.' };
    const payload = data as { card?: DepositCardRow; duplicate?: boolean; topup_amount?: number };
    const card = payload.card;
    return {
      ok: true,
      card: card ? rowToCard(card) : undefined,
      duplicate: Boolean(payload.duplicate),
      topupAmount: payload.topup_amount !== undefined ? Number(payload.topup_amount) : undefined,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Неизвестная ошибка' };
  }
}

export interface ConsumeResult {
  consumption: Consumption;
  beansBalanceAfter: number;
  beansExpireAt: string | null;
  card: DepositCard | null;
  duplicate: boolean;
}

// Проведение чека (потребление). Состав оплаты: зёрна (≤ 50% чека и ≤ живого
// баланса — сервер сам clamp'ит к доступному), карта (≤ баланса карты),
// остаток — наличные. Кэшбэк и прогресс ранга — внутри той же транзакции.
// idempotencyKey (0056) защищает от повторного чека при retry/двойном тапе:
// повтор с тем же ключом возвращает исходный результат с duplicate=true.
export async function consume(
  guestId: string,
  shopId: string,
  grossAmount: number,
  beansRedeem: number,
  cardPay: number,
  idempotencyKey?: string
): Promise<{ ok: boolean; error?: string; result?: ConsumeResult }> {
  try {
    const supabase = getBrowserSupabaseClient();
    const { data, error } = await supabase.rpc('loyalty_consume', {
      p_guest_id: guestId,
      p_shop_id: shopId,
      p_gross_amount: grossAmount,
      p_beans_redeem: beansRedeem,
      p_card_pay: cardPay,
      p_idempotency_key: idempotencyKey ?? null,
    });
    if (error || !data) return { ok: false, error: error?.message ?? 'Не удалось провести чек.' };
    const payload = data as {
      consumption?: LoyaltyConsumptionRow;
      beans_balance_after?: number;
      beans_expire_at?: string | null;
      card?: DepositCardRow | null;
      duplicate?: boolean;
    };
    if (!payload.consumption) return { ok: false, error: 'Пустой ответ сервера.' };
    return {
      ok: true,
      result: {
        consumption: rowToConsumption(payload.consumption),
        beansBalanceAfter: Number(payload.beans_balance_after ?? 0),
        beansExpireAt: payload.beans_expire_at ?? null,
        card: payload.card ? rowToCard(payload.card) : null,
        duplicate: Boolean(payload.duplicate),
      },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Неизвестная ошибка' };
  }
}

// Орден: ручное назначение/снятие ранга гостю (только cafe_admin — проверка
// внутри RPC). rankId null — снять орден.
export async function assignOrden(
  guestId: string,
  shopId: string,
  rankId: string | null,
  pinned: boolean
): Promise<{ ok: boolean; error?: string; status?: GuestShopStatus }> {
  try {
    const supabase = getBrowserSupabaseClient();
    const { data, error } = await supabase.rpc('loyalty_assign_orden', {
      p_guest_id: guestId,
      p_shop_id: shopId,
      p_rank_id: rankId,
      p_pinned: pinned,
    });
    if (error || !data) return { ok: false, error: error?.message ?? 'Не удалось назначить орден.' };
    const status = (data as { status?: GuestShopStatusRow }).status;
    return { ok: true, status: status ? rowToStatus(status) : undefined };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Неизвестная ошибка' };
  }
}

// ЛК гостя: по карточке на каждую кофейню контура «Зал», где есть статус
// и/или карта. Effective-ранг/зёрна/сгорание — read-time из RPC.
export async function fetchGuestHallCards(guestId: string): Promise<GuestHallCard[]> {
  try {
    const supabase = getBrowserSupabaseClient();
    const [statusesRes, cardsRes] = await Promise.all([
      supabase.from('guest_shop_statuses').select('*').eq('guest_id', guestId),
      supabase.from('deposit_cards').select('*').eq('guest_id', guestId),
    ]);

    const statuses = ((statusesRes.data ?? []) as GuestShopStatusRow[]).map(rowToStatus);
    const cards = ((cardsRes.data ?? []) as DepositCardRow[]).map(rowToCard);

    const shopIds = Array.from(new Set([...statuses.map((s) => s.shopId), ...cards.map((c) => c.shopId)]));
    if (shopIds.length === 0) return [];

    const { data: rankRows } = await supabase
      .from('shop_ranks')
      .select('*')
      .eq('circuit', HALL_CIRCUIT)
      .in('shop_id', shopIds);
    const ranksByShop = new Map<string, ShopRank[]>();
    for (const row of (rankRows ?? []) as ShopRankRow[]) {
      const rank = rowToRank(row);
      const list = ranksByShop.get(rank.shopId) ?? [];
      list.push(rank);
      ranksByShop.set(rank.shopId, list);
    }
    for (const list of ranksByShop.values()) list.sort((a, b) => a.rankOrder - b.rankOrder);

    return Promise.all(
      shopIds.map(async (shopId) => {
        const status = statuses.find((s) => s.shopId === shopId) ?? null;
        const card = cards.find((c) => c.shopId === shopId) ?? null;
        const ranks = ranksByShop.get(shopId) ?? [];
        const metrics = await fetchGuestMetrics(guestId, shopId);
        const effectiveRank = ranks.find((rank) => rank.id === metrics.effectiveRankId) ?? null;
        const isOrden = Boolean(status?.ordenRankId && status.ordenPinned);
        return {
          shopId,
          status,
          effectiveRank,
          ordenRank: isOrden ? ranks.find((rank) => rank.id === status?.ordenRankId) ?? null : null,
          isOrden,
          ranks,
          nextRank: nextRankAbove(ranks, metrics.spend30d),
          spend30d: metrics.spend30d,
          beansBalance: metrics.beansBalance,
          beansExpireAt: metrics.beansExpireAt,
          card,
        };
      })
    ).then((cardsOut) => cardsOut.sort((a, b) => a.shopId.localeCompare(b.shopId)));
  } catch {
    return [];
  }
}

// Стартовая карта нового гостя до первого визита: живая лестница shop_ranks
// пилотной кофейни (при сбое чтения — DEFAULT_HALL_RANKS внутри buildStarterHallCard).
export async function fetchStarterHallCard(shopId: string = PILOT_LOYALTY_SHOP_ID): Promise<GuestHallCard> {
  const ranks = await fetchShopRanks(shopId);
  return buildStarterHallCard(shopId, ranks);
}

// История операций гостя для ЛК: чеки + движения зёрен + движения карты,
// склеенные в один список по времени (новые первыми). Показываем окно
// HISTORY_WINDOW_MONTHS месяцев — старше гостю не видно (выборка, данные в
// базе остаются). Строки чеков — без сумм в рублях (пакет №4): гость видит
// только зёрна; движения депозитной карты (пополнение/оплата) — про его
// собственный баланс, там суммы остаются.
export async function fetchGuestHistory(guestId: string, limit = 60): Promise<LoyaltyHistoryItem[]> {
  try {
    const supabase = getBrowserSupabaseClient();
    const windowStart = new Date();
    windowStart.setMonth(windowStart.getMonth() - HISTORY_WINDOW_MONTHS);
    const windowIso = windowStart.toISOString();
    const [consumptionsRes, beansRes, cardsRes, ledgerRes] = await Promise.all([
      supabase.from('loyalty_consumptions').select('*').eq('guest_id', guestId).gte('created_at', windowIso).order('created_at', { ascending: false }).limit(limit),
      supabase.from('beans_ledger').select('*').eq('guest_id', guestId).gte('created_at', windowIso).order('created_at', { ascending: false }).limit(limit),
      supabase.from('deposit_cards').select('*').eq('guest_id', guestId),
      supabase.from('deposit_card_ledger').select('*').gte('created_at', windowIso).order('created_at', { ascending: false }).limit(limit),
    ]);
    const cardShopById = new Map(((cardsRes.data ?? []) as DepositCardRow[]).map((row) => [row.id, row.shop_id]));
    const items: LoyaltyHistoryItem[] = [];
    for (const row of (consumptionsRes.data ?? []) as LoyaltyConsumptionRow[]) {
      const c = rowToConsumption(row);
      // Пакет №4, живой пилот: сумму чека в рублях гостю не показываем —
      // только движение зёрен, дату и кофейню. Состав оплаты (карта/наличные)
      // тоже уходит: это раскрытие суммы чека по частям. Начисления/списания,
      // RPC и БД не меняются — только строка отображения.
      items.push({
        id: `consumption-${c.id}`,
        at: c.createdAt,
        kind: 'consumption',
        label: 'Покупка',
        detail: [
          c.beansEarned > 0 ? `+${c.beansEarned} зёрен` : null,
          c.beansRedeemed > 0 ? `−${c.beansRedeemed} зёрен` : null,
          c.welcomeGranted > 0 ? `приветственные +${c.welcomeGranted}` : null,
        ].filter(Boolean).join(' · '),
        shopId: c.shopId,
      });
    }
    for (const row of (beansRes.data ?? []) as BeansLedgerRow[]) {
      const entry = rowToBeansEntry(row);
      const label = entry.reason === 'welcome' ? 'Приветственные зёрна' : entry.reason === 'earn' ? 'Кэшбэк зёрнами' : 'Списание зёрен';
      items.push({
        id: `beans-${entry.id}`,
        at: entry.createdAt,
        kind: 'beans',
        label,
        detail: `${entry.delta > 0 ? '+' : ''}${entry.delta} зёрен`,
        shopId: entry.shopId,
      });
    }
    for (const row of (ledgerRes.data ?? []) as DepositCardLedgerRow[]) {
      const entry = rowToCardLedger(row);
      const shopId = cardShopById.get(entry.cardId);
      if (!shopId) continue;
      items.push({
        id: `card-${entry.id}`,
        at: entry.createdAt,
        kind: 'card',
        label: entry.reason === 'topup' ? 'Пополнение карты' : 'Оплата картой',
        detail: `${entry.delta > 0 ? '+' : ''}${entry.delta.toLocaleString('ru-RU')} ₽`,
        shopId,
      });
    }
    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
  } catch {
    return [];
  }
}

// Dashboard's "Карты гостей" registry — every deposit card ever sold at this
// shop (карта одна на гостя — это и есть полный реестр).
export async function fetchShopCards(shopId: string): Promise<DepositCard[]> {
  try {
    const supabase = getBrowserSupabaseClient();
    const { data, error } = await supabase
      .from('deposit_cards')
      .select('*')
      .eq('shop_id', shopId)
      .order('updated_at', { ascending: false });
    if (error || !data) return [];
    return (data as DepositCardRow[]).map(rowToCard);
  } catch {
    return [];
  }
}

// Dashboard's журнал чеков — сверка с кассой Yuma (интеграции оплаты нет,
// этот журнал существует, чтобы менеджер сверялся с отчётами кассы вручную).
export async function fetchShopConsumptions(shopId: string, limit = 200): Promise<Consumption[]> {
  try {
    const supabase = getBrowserSupabaseClient();
    const { data, error } = await supabase
      .from('loyalty_consumptions')
      .select('*')
      .eq('shop_id', shopId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    return (data as LoyaltyConsumptionRow[]).map(rowToConsumption);
  } catch {
    return [];
  }
}

// Чеки за скользящее окно (экран «Аномалии»): те же RLS, что и у журнала
// сверки, выборка по дате + потолок строк, чтобы агрегация жила на клиенте
// и оба переключателя (неделя/месяц) не дёргали базу заново. Результат
// отличает «чеков нет» (ok, пустые rows) от «не загрузилось» (ok: false) —
// иначе сбой чтения неотличим от честного отсутствия данных. Обрезка
// детектится запросом limit+1: хвостовая строка — не данные, а флаг «за окно
// чеков больше, чем показано» (иначе ровно limit чеков выглядел бы обрезанным).
export type ShopConsumptionsResult =
  | { ok: true; rows: Consumption[]; truncated: boolean }
  | { ok: false };

export async function fetchShopConsumptionsSince(
  shopId: string,
  sinceDays: number,
  limit = ANOMALY_FETCH_LIMIT,
): Promise<ShopConsumptionsResult> {
  try {
    const supabase = getBrowserSupabaseClient();
    const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString();
    const { data, error } = await supabase
      .from('loyalty_consumptions')
      .select('*')
      .eq('shop_id', shopId)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(limit + 1);
    if (error || !data) return { ok: false };
    const rows = data as LoyaltyConsumptionRow[];
    return {
      ok: true,
      rows: rows.slice(0, limit).map(rowToConsumption),
      truncated: rows.length > limit,
    };
  } catch {
    return { ok: false };
  }
}

// Имена бариста для «Аномалий»: профили staff кофейня из браузера не читает
// (политика 0013 — staff читает display_name только у энтузиастов), поэтому
// имена берём из учёток команды — тот же GET, что и страница «Команда».
export async function fetchCafeBaristaNames(): Promise<Map<string, string>> {
  try {
    const response = await fetch('/api/cafe/staff/barista-accounts', { cache: 'no-store' });
    const result = (await response.json().catch(() => ({}))) as {
      accounts?: { userId?: string; name?: string }[];
    };
    if (!response.ok || !result.accounts) return new Map();
    return new Map(
      result.accounts.flatMap((account) =>
        account.userId && account.name ? [[account.userId, account.name]] : [],
      ),
    );
  } catch {
    return new Map();
  }
}
