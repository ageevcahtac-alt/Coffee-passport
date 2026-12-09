'use client';

import Link from 'next/link';
import { PRO_GRINDER_MODELS, ESPRESSO_MACHINE_MODELS } from '@/lib/types/coffee';
import { getRoasterById } from '@/lib/data/roasters';
import { EquipmentGarage } from '@/components/coffee/EquipmentGarage';
import { useStaffSession } from '@/lib/auth/staffSession';

export default function RoasterEquipmentPage() {
  const { roasterId } = useStaffSession();
  const roaster = roasterId ? getRoasterById(roasterId) : undefined;

  return (
    <main className="min-h-dvh px-6 py-16">
      <div className="max-w-md mx-auto w-full">
        <p className="text-xs uppercase tracking-widest2 text-bordeaux-dim font-body mb-2">
          {roaster?.name ?? 'Обжарщик'}
        </p>
        <h1 className="font-display text-2xl text-bordeaux mb-2">Гараж ростерии</h1>
        <p className="text-sm text-bordeaux-dim mb-8">
          Эталонный сетап обжарочной — ориентир для бенчмарк-рецептов, которые вы публикуете к лотам.
        </p>

        <EquipmentGarage
          ownerId={roasterId ?? ''}
          ownerName={roaster?.name ?? 'Обжарщик'}
          ownerKind="roaster"
          grinderOptions={PRO_GRINDER_MODELS}
          machineOptions={ESPRESSO_MACHINE_MODELS}
        />

        <Link href="/dashboard/roaster" className="text-sm text-bordeaux underline underline-offset-2 hover:text-bordeaux mt-8 inline-block">
          ← Лоты
        </Link>
      </div>
    </main>
  );
}
