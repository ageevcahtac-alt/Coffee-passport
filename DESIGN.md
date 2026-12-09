# Design Plan — Coffee Passport

## Grounding
Subject: a digital cupping/grading ritual made personal. Specialty coffee already has its
own visual world — cupping score sheets, kraft sample bags, grading stamps, paper tags tied
to burlap. That vernacular is the design material here, not a generic "coffee shop" mood
(no beans-and-latte-art clichés, no coffee-brown-on-cream template).

## Signature element
The **Q-score seal**: a circular stamp (like a wax seal / inspector's stamp on a cupping
form), rendered in bordeaux monospace numerals inside a coral hairline-ringed circle,
slightly rotated. It appears once per passport, is never reused as decoration elsewhere.
Everything else stays quiet so this reads as an event, not a badge.

## Palette (named, not default)
Фирменная палитра магазина xocoffee.ru (перекраска 2026-12-09, обоснование и маппинг —
`docs/reports/palette-recon.md`). Живой источник токенов — блок `@theme` в
`app/globals.css`; каждому токену — одна роль.

- `powder` #F7EDE8 — основной фон приложения; производные: `powder-deep` #EFDCD4
  (subtle-заливки), `powder-line` #E7D2C8 (hairline-рамки), `powder-hover` #FDF6F2
- `surface` #FFFFFF — карточки/инпуты; рамка карточек `surface-line` #EAD9D1
- `bordeaux` #722F37 — основной текст и тёмные поверхности, focus-ring;
  производные: `bordeaux-deep` #4A1F24 (глубокие поверхности), `bordeaux-dim` #8A5A5E
  (secondary/muted текст 4.92:1), `bordeaux-mute` #A67D73 (слабый текст/декор)
- `coral` #FF6F61 — главный акцент: ДЕКОР и графика без белого текста (белый на нём
  2.73:1 — не проходит AA); производные: `coral-deep` #C94837 (CTA-фон + белый текст
  4.70:1), `coral-text` #BB3F34 (тёплый акцент-текст), `coral-light` #FBE3DF /
  `coral-softer` #F7D2CC / `coral-tint` #F4A89B (светлые заливки)
- `turquoise` #5FBDB6 — вторичный акцент; `turquoise-deep` #27706A — личная оценка
  (намеренно не бордо: различие «моя оценка vs Q-score» — ядро продукта) и info
- `pistachio` #A8C3A0 — теги «свежее»; `pistachio-light` #E9F0E6 (фон тега),
  `pistachio-deep` #4E7048 (success-текст)
- `terracotta` #B03A2E — единственное «urgency» (лот снимается с меню); семантический
  алиас `error` — то же значение
- `umber` #7A551C — warning-текст (countdown и т.п.); семантические алиасы:
  `success` #4E7048, `warning` #7A551C, `info` #27706A

Бренд-исключение: градиент степени обжарки (Agtron-шкала) — инфографика прожарки зерна,
не красится (см. комментарий в `RoastProfileSummaryCard.tsx`).

## Type
- Display: **Fraunces** (variable, warm ink-trap serif with real character at large sizes) —
  used with restraint, only for hero headline, coffee names, and section titles.
- Body: **Inter** — clean, high-legibility UI text.
- Utility/mono: **IBM Plex Mono** — all *numbers that mean something precise* (Q-score,
  altitude, ratings, roast dates, lot codes) render in mono. This is deliberate: it makes
  the measured/graded data visually distinct from prose, echoing a lab or cupping form.

## Layout concept
Mobile-first, single-column, generous vertical rhythm. The passport page is structured like
a physical passport/cupping form: a header block (roaster + coffee name), a stamped seal
(Q-score), then labeled data rows (not a card grid) — because passports and grading sheets
are read top-to-bottom as a form, not scanned as tiles.

```
┌────────────────────────┐
│  ETHIOPIA GUJI          │ <- Fraunces, large
│  XO COFFEE              │ <- bark, small caps
│                         │
│      ( 87.0 )           │ <- bordeaux seal, mono, rotated -2deg
│    Q-SCORE · SPECIALTY  │
│                         │
│  Origin ─────────────── │ <- hairline rule, eyebrow label
│  🇪🇹 Ethiopia · Guji     │
│                         │
│  Coffee details ─────── │
│  Producer     ...       │ <- label/value rows, mono values
│  Variety      ...       │
│  ...                    │
│                         │
│  Flavor profile ─────── │
│  🍑 🌸 🍋 🍯 chips        │
│                         │
│  Your experience ────── │
│  [ I TRIED THIS COFFEE ]│ <- coral-deep primary button
└────────────────────────┘
```

## Motion
Minimal, purposeful only: the seal does a small stamp-down scale+fade on first render of the
passport page (once, ~250ms), and rating stars fill with a quick sequential pop. No ambient
or scroll-triggered effects — the content is inherently calm and shouldn't compete with it.

## Self-critique
Cut: initial idea had a rotating "coffee bean" loading spinner — too decorative, removed.
Cut: numbered 01/02/03 section markers — the sections aren't a sequence, so dropped in favor
of plain labeled dividers. Kept the seal as the one bold risk; everything else stays disciplined.