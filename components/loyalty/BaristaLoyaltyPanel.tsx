'use client';

import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { QrScanner } from '@/components/coffee/QrScanner';
import { extractGuestId } from '@/lib/utils/guestQr';
import { normalizeGuestCode } from '@/lib/utils/guestCode';
import { resolveAttemptKey, type PendingAttempt } from '@/lib/utils/id';
import {
  consume,
  fetchGuestProfile,
  fetchGuestProfileByCode,
  fetchGuestShopContext,
  purchaseCard,
} from '@/lib/data/loyalty';
import {
  beansCountdown,
  buildConsumeReceipt,
  CARD_NOMINALS,
  maxBeansForCheck,
  pluralizeDays,
  type BaristaReceipt,
  type DepositCard,
  type GuestShopStatus,
  type ShopRank,
} from '@/lib/types/loyalty';

interface GuestContext {
  id: string;
  displayName: string | null;
  favoriteDrink: string | null;
  status: GuestShopStatus | null;
  ranks: ShopRank[];
  effectiveRank: ShopRank | null;
  spend30d: number;
  beansBalance: number;
  beansExpireAt: string | null;
  card: DepositCard | null;
}

type Mode = 'idle' | 'scanning' | 'guest' | 'result';
type Action = null | 'sell';
type Plan = 'card' | 'beans' | 'earn';

const fieldClasses =
  'w-full rounded-md border border-powder-line bg-surface px-4 py-3 text-sm ' +
  'text-ink placeholder:text-ink-dim focus:border-coral-cta';

const fmt = (value: number) => value.toLocaleString('ru-RU');

// Barista's loyalty console (stage 1, контур «Зал»): scan a guest's QR →
// карточка гостя (имя + любимый напиток крупно) → сумма чека → три действия:
//   💳 списать с карты (частичное списание, нехватка — доплата живыми);
//   ☕ списать зёрна (≤ 50% чека, остаток — доплата);
//   ✨ только начислить кэшбэк.
// Каждое действие — с модальным подтверждением итога. Все правила (потолок
// 50%, clamp к балансам, кэшбэк на денежную часть, приветственные 300) — в
// RPC loyalty_consume (0039/0040/0046); этот компонент рисует, что сервер
// вернул, и глушит двойной тап рефом-in-flight, чтобы повторное нажатие не
// провело чек дважды.
export function BaristaLoyaltyPanel({ shopId }: { shopId: string }) {
  const [mode, setMode] = useState<Mode>('idle');
  const [manualCode, setManualCode] = useState('');
  const [manualGuestCode, setManualGuestCode] = useState('');
  const [scanError, setScanError] = useState('');
  const [guest, setGuest] = useState<GuestContext | null>(null);
  const [guestViaCode, setGuestViaCode] = useState(false);
  const [action, setAction] = useState<Action>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const lookupInFlight = useRef(false);
  const pendingConsumeRef = useRef<PendingAttempt | null>(null);
  const pendingSellRef = useRef<PendingAttempt | null>(null);
  const [receipt, setReceipt] = useState<BaristaReceipt | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  // Sell/top-up form
  const [nominal, setNominal] = useState<number>(CARD_NOMINALS[0]);

  // Consume plan: сумма чека + открытая модалка действия
  const [grossAmount, setGrossAmount] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [beansInput, setBeansInput] = useState('');

  async function loadGuest(guestId: string, options?: { viaCode?: boolean }) {
    if (lookupInFlight.current || inFlight.current) return;
    lookupInFlight.current = true;
    setScanError('');
    try {
      const profile = await fetchGuestProfile(guestId);
      if (!profile) {
        setScanError('Гость не найден — попробуйте отсканировать код ещё раз.');
        return;
      }
      const context = await fetchGuestShopContext(guestId, shopId);
      setGuest({
        id: profile.id,
        displayName: profile.displayName,
        favoriteDrink: profile.favoriteDrink,
        status: context.status,
        ranks: context.ranks,
        effectiveRank: context.effectiveRank,
        spend30d: context.spend30d,
        beansBalance: context.beansBalance,
        beansExpireAt: context.beansExpireAt,
        card: context.card,
      });
      setGuestViaCode(options?.viaCode ?? false);
      setMode('guest');
      setAction(null);
      setReceipt(null);
      setMessage(null);
      setGrossAmount('');
      setPlan(null);
      setBeansInput('');
    } finally {
      lookupInFlight.current = false;
    }
  }

  function handleDecode(raw: string) {
    const guestId = extractGuestId(raw);
    if (!guestId) return;
    void loadGuest(guestId);
  }

  function handleManualSubmit(event: FormEvent) {
    event.preventDefault();
    const guestId = extractGuestId(manualCode);
    if (!guestId) return;
    void loadGuest(guestId);
  }

  // Ручной фолбэк к QR (0051): гость называет 5 цифр — бариста вбивает код.
  // По коду открывается та же карточка, что и по QR; перед любым списанием
  // бариста обязан сверить личность голосом (подсказка на карточке) — 5 цифр
  // теоретически можно угадать.
  async function handleGuestCodeSubmit(event: FormEvent) {
    event.preventDefault();
    if (lookupInFlight.current || inFlight.current) return;
    const code = normalizeGuestCode(manualGuestCode);
    if (!code) return;
    lookupInFlight.current = true;
    setScanError('');
    try {
      const profile = await fetchGuestProfileByCode(code);
      if (!profile) {
        setScanError('Гость с таким кодом не найден — проверьте цифры.');
        return;
      }
      lookupInFlight.current = false;
      await loadGuest(profile.id, { viaCode: true });
    } finally {
      lookupInFlight.current = false;
    }
  }

  function reset() {
    setMode('idle');
    setGuest(null);
    setGuestViaCode(false);
    setAction(null);
    setMessage(null);
    setReceipt(null);
    setManualCode('');
    setManualGuestCode('');
    setGrossAmount('');
    setPlan(null);
    setBeansInput('');
    // pendingConsumeRef / pendingSellRef намеренно НЕ сбрасываем: если ответ
    // потерялся после коммита на сервере, повторное сканирование того же гостя
    // с теми же параметрами обязано уйти с тем же ключом идемпотентности (0056).
  }

  function startNewScan() {
    reset();
    setMode('scanning');
  }

  async function handleSell() {
    if (!guest || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const fingerprint = `${guest.id}:${shopId}:sell:${nominal}`;
      pendingSellRef.current = resolveAttemptKey(pendingSellRef.current, fingerprint);
      const result = await purchaseCard(guest.id, shopId, nominal, pendingSellRef.current.key);
      if (result.ok) {
        const amount = result.topupAmount ?? nominal;
        setReceipt({
          title: result.duplicate
            ? 'Пополнение уже проведено'
            : guest.card ? 'Карта пополнена' : 'Карта продана',
          lines: [
            `${result.duplicate ? 'Зачислено ранее' : 'Сумма'}: ${fmt(amount)} ₽`,
            `Баланс карты: ${fmt(result.card?.balance ?? 0)} ₽`,
            result.duplicate ? 'Повторный запрос не изменил баланс.' : 'Ранг и зёрна не изменились.',
          ],
        });
        setGuest(null);
        setAction(null);
        setMessage(null);
        setMode('result');
        pendingSellRef.current = null;
      } else {
        setMessage({ kind: 'error', text: result.error ?? 'Не удалось продать карту.' });
        setAction(null);
      }
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  const grossValue = Number(grossAmount) || 0;
  const rankPercent = guest?.effectiveRank?.beansPercent ?? 0;
  const beansMax = guest ? Math.min(maxBeansForCheck(grossValue), guest.beansBalance) : 0;
  // Превью считаем от клиентского clamp; в RPC уходит введённое значение —
  // сервер и есть источник истины (потолок 50%/баланс), итог бариста видит
  // в сообщении по факту ответа.
  const beansTyped = Math.max(0, Number(beansInput) || 0);
  const beansPlanned = Math.min(beansTyped, beansMax);
  const cardPlanned = guest?.card ? Math.min(grossValue, guest.card.balance) : 0;
  const cardCash = Math.max(0, grossValue - cardPlanned);
  const beansCash = Math.max(0, grossValue - beansPlanned);
  const earnOnCard = Math.round((grossValue * rankPercent) / 100);
  const earnOnBeans = Math.round(((grossValue - beansPlanned) * rankPercent) / 100);
  const countdown = guest ? beansCountdown(guest.beansExpireAt) : null;

  function openPlan(next: Plan) {
    if (busy || inFlight.current) return;
    if (next === 'beans') setBeansInput(String(beansMax));
    setPlan(next);
  }

  async function handleConfirmPlan() {
    if (!guest || !plan || inFlight.current || grossValue <= 0) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const args =
        plan === 'card'
          ? { beans: 0, card: grossValue }
          : plan === 'beans'
            ? { beans: beansTyped, card: 0 }
            : { beans: 0, card: 0 };
      const fingerprint = `${guest.id}:${shopId}:consume:${plan}:${grossValue}:${args.beans}:${args.card}`;
      pendingConsumeRef.current = resolveAttemptKey(pendingConsumeRef.current, fingerprint);
      const result = await consume(guest.id, shopId, grossValue, args.beans, args.card, pendingConsumeRef.current.key);
      setPlan(null);
      if (result.ok && result.result) {
        setReceipt(buildConsumeReceipt(result.result.consumption, result.result.beansBalanceAfter));
        setGuest(null);
        setGrossAmount('');
        setBeansInput('');
        setMessage(null);
        setMode('result');
        pendingConsumeRef.current = null;
      } else {
        setMessage({ kind: 'error', text: result.error ?? 'Не удалось провести чек.' });
      }
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  return (
    <div className="rounded-md border border-powder-line bg-surface p-5 mb-10">
      <p className="section-label mb-4">Лояльность гостя</p>

      {mode === 'idle' && (
        <div className="flex flex-col gap-4">
          <button
            type="button"
            onClick={() => setMode('scanning')}
            className="inline-flex items-center justify-center w-full rounded-md bg-coral-cta
                       text-surface font-body font-medium text-sm px-6 py-4
                       hover:bg-coral-cta-hover transition-colors"
          >
            📷 Сканировать карту гостя
          </button>
          <form onSubmit={handleManualSubmit} className="flex gap-2">
            <input
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Или введите ID гостя вручную"
              className={fieldClasses}
            />
            <button
              type="submit"
              disabled={!manualCode.trim()}
              className="shrink-0 rounded-md border border-powder-line px-4 text-sm text-ink
                         hover:bg-powder-deep transition-colors disabled:opacity-40"
            >
              Найти
            </button>
          </form>
          <form onSubmit={handleGuestCodeSubmit} className="flex gap-2">
            <input
              value={manualGuestCode}
              onChange={(e) => setManualGuestCode(e.target.value)}
              placeholder="Код гостя: 5 цифр"
              inputMode="numeric"
              autoComplete="off"
              maxLength={5}
              className={fieldClasses}
            />
            <button
              type="submit"
              disabled={!normalizeGuestCode(manualGuestCode)}
              className="shrink-0 rounded-md border border-coral bg-coral-light/10 px-4 text-sm text-ink
                         hover:bg-coral-light/20 transition-colors disabled:opacity-40"
            >
              Найти
            </button>
          </form>
          {scanError && <p className="text-xs text-ink-dim">⚠ {scanError}</p>}
        </div>
      )}

      {mode === 'scanning' && (
        <div className="flex flex-col gap-3">
          <QrScanner onDecode={handleDecode} onError={setScanError} />
          {scanError && <p className="text-xs text-ink-dim">⚠ {scanError}</p>}
          <button type="button" onClick={reset} className="text-xs text-ink-dim underline underline-offset-2 hover:text-ink">
            Отмена
          </button>
        </div>
      )}

      {mode === 'result' && receipt && (
        <div role="status" className="flex flex-col items-center gap-4 py-2 text-center">
          <span
            className="w-14 h-14 rounded-full bg-pistachio-light text-success flex items-center justify-center text-3xl"
            aria-hidden="true"
          >
            ✓
          </span>
          <h3 className="font-display text-2xl text-ink leading-tight">{receipt.title}</h3>
          <div className="w-full rounded-md bg-pistachio-light/70 px-4 py-3 flex flex-col gap-1 text-sm text-ink">
            {receipt.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          <p className="text-xs text-ink-dim">
            Карточка гостя закрыта. Для следующей операции отсканируйте QR-код гостя.
          </p>
          <button
            type="button"
            onClick={startNewScan}
            className="inline-flex items-center justify-center w-full rounded-md bg-coral-cta
                       text-surface font-body font-medium text-sm px-6 py-4
                       hover:bg-coral-cta-hover transition-colors"
          >
            📷 Сканировать следующего гостя
          </button>
          <button
            type="button"
            onClick={reset}
            className="text-xs text-ink-dim underline underline-offset-2 hover:text-ink"
          >
            Ввести код вручную
          </button>
        </div>
      )}

      {mode === 'guest' && guest && (
        <div className="flex flex-col gap-5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h3 className="font-display text-2xl text-ink leading-tight">
                {guest.displayName || 'Гость без имени'}
              </h3>
              {guestViaCode && <GuestIdentityHint />}
              {guest.favoriteDrink ? (
                <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-turquoise-soft/70 border border-turquoise/60 px-3 py-1 text-sm text-ink">
                  ☕ <span className="font-medium">{guest.favoriteDrink}</span>
                  <span className="text-[11px] text-ink-dim">— как обычно?</span>
                </p>
              ) : (
                <p className="text-xs text-ink-dim mt-1.5">Любимый напиток не указан</p>
              )}
              <p className="text-xs text-ink-dim mt-2 flex flex-wrap items-center gap-1.5">
                {guest.effectiveRank ? (
                  <>
                    <span
                      className="inline-block w-2 h-2 rounded-full align-middle"
                      style={{ backgroundColor: guest.effectiveRank.colorHex }}
                      aria-hidden="true"
                    />
                    <span>{guest.effectiveRank.rankName}</span>
                    <span className="rounded-full bg-lemon text-lemon-ink font-medium px-2 py-0.5">
                      кэшбэк {guest.effectiveRank.beansPercent}%
                    </span>
                    {guest.status?.ordenRankId && guest.status.ordenPinned ? <span>· 🎖 орден</span> : null}
                  </>
                ) : (
                  'Без ранга · кэшбэк 0%'
                )}
              </p>
            </div>
            <button type="button" onClick={reset} className="text-xs text-ink-dim underline underline-offset-2 hover:text-ink shrink-0">
              Другой гость
            </button>
          </div>

          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-ink-dim text-xs mb-0.5">Траты за 30 дней, ₽</dt>
              <dd className="data-value text-ink">{fmt(guest.spend30d)}</dd>
            </div>
            <div className="rounded-md bg-lemon px-3 py-2">
              <dt className="text-lemon-ink text-xs mb-0.5">Зёрна</dt>
              <dd className="data-value text-lemon-ink">
                {fmt(guest.beansBalance)}
                {countdown && !countdown.expired && (
                  <span className="block text-[11px] text-lemon-ink">
                    сгорят через {countdown.days} {pluralizeDays(countdown.days)}
                  </span>
                )}
              </dd>
            </div>
          </dl>

          {guest.card && (
            <p className="text-sm text-ink">
              💳 Карта: <span className="data-value">{fmt(guest.card.balance)} ₽</span>
            </p>
          )}

          {message && (
            <p className={`text-sm ${message.kind === 'ok' ? 'text-pistachio-deep' : 'text-ink-dim'}`}>
              {message.kind === 'ok' ? '✓ ' : '⚠ '}
              {message.text}
            </p>
          )}

          {action === null && (
            <div className="flex flex-col gap-3">
              <div>
                <label htmlFor="consume-amount" className="block text-xs text-ink-dim mb-1.5">
                  Сумма чека, ₽
                </label>
                <input
                  id="consume-amount"
                  type="number"
                  min="0"
                  step="1"
                  value={grossAmount}
                  onChange={(e) => setGrossAmount(e.target.value)}
                  className={fieldClasses}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {guest.card && (
                  <button
                    type="button"
                    onClick={() => openPlan('card')}
                    disabled={grossValue <= 0 || busy}
                    className="rounded-md border border-coral bg-coral-light/10 text-ink text-sm px-3 py-3
                               hover:bg-coral-light/20 transition-colors disabled:opacity-40"
                  >
                    💳 Списать с карты
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openPlan('beans')}
                  disabled={grossValue <= 0 || busy}
                  className="rounded-md border border-powder-line text-ink text-sm px-3 py-3
                             hover:bg-powder-deep transition-colors disabled:opacity-40"
                >
                  ☕ Списать зёрна
                </button>
                <button
                  type="button"
                  onClick={() => openPlan('earn')}
                  disabled={grossValue <= 0 || busy}
                  className="rounded-md bg-coral-cta text-surface text-sm px-3 py-3
                             hover:bg-coral-cta-hover transition-colors disabled:opacity-40"
                >
                  ✨ Только начислить
                </button>
              </div>

              <button
                type="button"
                onClick={() => setAction('sell')}
                disabled={busy}
                className="text-xs text-ink-dim underline underline-offset-2 hover:text-ink self-start disabled:opacity-40"
              >
                {guest.card ? 'Пополнить карту' : 'Продать карту-депозит'}
              </button>
            </div>
          )}

          {action === 'sell' && (
            <div className="flex flex-col gap-3">
              <p className="text-xs text-ink-dim">Номинал карты-депозита (баланс не сгорает)</p>
              <div className="grid grid-cols-4 gap-2">
                {CARD_NOMINALS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setNominal(option)}
                    aria-pressed={nominal === option}
                    className={`rounded-md border py-2.5 text-xs data-value transition-colors ${
                      nominal === option ? 'border-coral bg-coral-light/10 text-ink' : 'border-powder-line text-ink'
                    }`}
                  >
                    {fmt(option)} ₽
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-ink-dim">
                Покупка карты не даёт ни прогресса ранга, ни зёрен — только оплата с карты.
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setAction(null)}
                  className="flex-1 rounded-md border border-powder-line text-ink text-sm px-4 py-3 hover:bg-powder-deep transition-colors"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  onClick={handleSell}
                  disabled={busy}
                  className="flex-[2] rounded-md bg-coral-cta text-surface text-sm px-4 py-3
                             hover:bg-coral-cta-hover transition-colors disabled:opacity-40"
                >
                  {busy ? 'Продаём…' : `${guest.card ? 'Пополнить' : 'Продать'} за ${fmt(nominal)} ₽`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {plan && guest && grossValue > 0 && (
        <ConfirmPlanModal
          title={
            plan === 'card' ? 'Списать с карты' : plan === 'beans' ? 'Списать зёрна' : 'Только начислить кэшбэк'
          }
          onClose={() => {
            if (!busy) setPlan(null);
          }}
          onConfirm={handleConfirmPlan}
          busy={busy}
        >
          {plan === 'card' && guest.card && (
            <div className="flex flex-col gap-2 text-sm text-ink">
              <PlanRow label="Чек" value={`${fmt(grossValue)} ₽`} />
              <PlanRow label="С карты" value={`${fmt(cardPlanned)} ₽ (баланс ${fmt(guest.card.balance)} ₽)`} />
              {cardCash > 0 && <PlanRow label="Доплата живыми" value={`${fmt(cardCash)} ₽`} accent />}
              {cardCash === 0 && <PlanRow label="Доплата живыми" value="не нужна" />}
              <PlanRow label="Кэшбэк" value={`+${fmt(earnOnCard)} зёрен (${rankPercent}%)`} />
              <p className="text-[11px] text-ink-dim">
                Прогресс ранга идёт на всю сумму чека. Баланса не хватит — спишется весь остаток.
              </p>
            </div>
          )}
          {plan === 'beans' && (
            <div className="flex flex-col gap-2 text-sm text-ink">
              <PlanRow label="Чек" value={`${fmt(grossValue)} ₽`} />
              <label className="block">
                <span className="block text-xs text-ink-dim mb-1.5">
                  Зёрнами (максимум {fmt(beansMax)} — 50% чека, доступно {fmt(guest.beansBalance)})
                </span>
                <input
                  id="plan-beans"
                  type="number"
                  min="0"
                  step="1"
                  max={beansMax}
                  value={beansInput}
                  onChange={(e) => setBeansInput(e.target.value)}
                  disabled={beansMax === 0}
                  placeholder={beansMax === 0 ? 'Нет живых зёрен' : '0'}
                  className={fieldClasses}
                />
              </label>
              <PlanRow label="Доплата живыми" value={`${fmt(beansCash)} ₽`} accent />
              <PlanRow label="Кэшбэк на денежную часть" value={`+${fmt(earnOnBeans)} зёрен (${rankPercent}%)`} />
            </div>
          )}
          {plan === 'earn' && (
            <div className="flex flex-col gap-2 text-sm text-ink">
              <PlanRow label="Чек" value={`${fmt(grossValue)} ₽`} />
              <PlanRow label="Списаний" value="нет" />
              <PlanRow label="Кэшбэк" value={`+${fmt(earnOnCard)} зёрен (${rankPercent}%)`} accent />
            </div>
          )}
        </ConfirmPlanModal>
      )}
    </div>
  );
}

function PlanRow({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-ink-dim">{label}</span>
      <span className={`data-value text-right ${accent ? 'text-ink' : 'text-ink'}`}>{value}</span>
    </div>
  );
}

// Подсказка сверки личности при ручном вводе 5-значного кода (0051): код
// можно угадать, поэтому карточка (имя + любимый напиток) показывается
// баристе ДО любого списания — бариста обязан спросить гостя, как его зовут,
// и только потом вбивать сумму чека. Выделена в компонент, чтобы зафиксировать
// поведение SSR-тестом (components/loyalty/BaristaLoyaltyPanel.test.ts).
export function GuestIdentityHint() {
  return (
    <p className="mt-1.5 rounded-md border border-coral bg-coral-light/10 px-3 py-1.5 text-xs text-ink">
      🔎 Найдено по коду — перед списанием спросите гостя, как его зовут, и сверьте с карточкой.
    </p>
  );
}

function ConfirmPlanModal({
  title,
  children,
  busy,
  onClose,
  onConfirm,
}: {
  title: string;
  children: ReactNode;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 px-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm rounded-md bg-surface p-5"
      >
        <p className="font-display text-lg text-ink mb-3">{title}</p>
        <div className="mb-5">{children}</div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="flex-1 rounded-md border border-powder-line text-ink text-sm px-4 py-3
                       hover:bg-powder-deep transition-colors disabled:opacity-40"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="flex-[2] rounded-md bg-coral-cta text-surface text-sm px-4 py-3
                       hover:bg-coral-cta-hover transition-colors disabled:opacity-40"
          >
            {busy ? 'Проводим…' : 'Подтвердить'}
          </button>
        </div>
      </div>
    </div>
  );
}
