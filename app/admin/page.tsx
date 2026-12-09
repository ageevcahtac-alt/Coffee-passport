'use client';

import { useState } from 'react';
import Link from 'next/link';

// Note: `next build` prerenders this page's initial client shell, which
// runs PartnerRequestsTab's fetch once server-side during the build. Until
// the partner_requests migration is applied, that logs a harmless
// "table not found" error in the build output — it doesn't fail the build,
// and the real fetch still runs correctly client-side at request time.
import { PartnerRequestsTab } from '@/components/admin/PartnerRequestsTab';
import { PartnersRegistryTab } from '@/components/admin/PartnersRegistryTab';
import { LegacyLotCreator } from '@/components/admin/LegacyLotCreator';
import { CommunityHighlights } from '@/components/coffee/CommunityHighlights';
import { useLots } from '@/lib/data/useLots';

type Tab = 'requests' | 'registry' | 'community' | 'legacy';

const TABS: { id: Tab; label: string }[] = [
  { id: 'requests', label: 'Заявки' },
  { id: 'registry', label: 'Реестр партнёров' },
  { id: 'community', label: 'Сообщество' },
  { id: 'legacy', label: 'Создать лот (Supabase)' },
];

// Role admin is checked by this segment's server layout (app/admin/layout.tsx).
export default function AdminPage() {
  const [tab, setTab] = useState<Tab>('requests');
  const allLots = useLots();

  return (
    <main className="min-h-dvh bg-powder px-6 py-12">
      <div className="max-w-2xl mx-auto w-full">
        <p className="text-xs uppercase tracking-widest2 text-bordeaux-dim font-body mb-2">
          Coffee Passport
        </p>
        <h1 className="font-display text-3xl text-bordeaux mb-2">Кабинет администратора</h1>
        <Link href="/dashboard/admin" className="inline-block text-sm text-bordeaux-dim hover:text-bordeaux mb-8">
          ← Обратная связь и мероприятия
        </Link>

        <nav className="flex gap-1 border-b border-powder-line mb-8 overflow-x-auto">
          {TABS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`shrink-0 px-4 py-3 text-sm font-body border-b-2 -mb-px transition-colors
                            ${active
                              ? 'border-coral text-bordeaux font-medium'
                              : 'border-transparent text-bordeaux-dim hover:text-bordeaux'}`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {tab === 'requests' && <PartnerRequestsTab />}
        {tab === 'registry' && <PartnersRegistryTab />}
        {tab === 'community' && <CommunityHighlights scopeLots={allLots} canApprove />}
        {tab === 'legacy' && <LegacyLotCreator />}
      </div>
    </main>
  );
}
