'use client';

import Link from 'next/link';
import { HOME_GRINDER_MODELS, ESPRESSO_MACHINE_MODELS } from '@/lib/types/coffee';
import { useCurrentUser } from '@/lib/auth/currentUser';
import { EquipmentGarage } from '@/components/coffee/EquipmentGarage';

const CURRENT_USER_NAME = 'Вы';

// Sits outside the (hub) tab group on purpose — "Оборудование" is a linked
// utility from Coffee Kitchen's header, not one of its two named
// subsections (Мой кофе / Мои рецепты), so it doesn't inherit that tab bar.
export default function EquipmentGaragePage() {
  const { userId, ready } = useCurrentUser();
  if (!ready || !userId) return null;

  return (
    <main className="min-h-dvh px-6 py-16">
      <div className="max-w-md mx-auto w-full">
        <p className="text-xs uppercase tracking-widest2 text-bordeaux-dim font-body mb-2">{CURRENT_USER_NAME}</p>
        <h1 className="font-display text-2xl text-bordeaux mb-2">Мой гараж</h1>
        <p className="text-sm text-bordeaux-dim mb-8">
          Сохранённый сетап подставляется автоматически при записи нового рецепта — выберите способ приготовления,
          и поля кофемолки/машины/воды заполнятся сами.
        </p>

        <EquipmentGarage
          ownerId={userId}
          ownerName={CURRENT_USER_NAME}
          ownerKind="enthusiast"
          grinderOptions={HOME_GRINDER_MODELS}
          machineOptions={ESPRESSO_MACHINE_MODELS}
        />

        <Link href="/coffee-kitchen" className="text-sm text-bordeaux underline underline-offset-2 hover:text-bordeaux mt-8 inline-block">
          ← Кофейная кухня
        </Link>
      </div>
    </main>
  );
}
