'use client';

import Link from 'next/link';
import { useStaffSession } from '@/lib/auth/staffSession';
import { PartnerProfileManager } from '@/components/partners/PartnerProfileManager';

// Раздел «Карточка предприятия» (0053) — кабинет обжарщика. См. аналог
// кофейни: app/dashboard/cafe/(hub)/partner-card/page.tsx.
export default function RoasterPartnerCardPage() {
  const { roasterId } = useStaffSession();

  return (
    <main className="min-h-dvh px-6 py-16">
      <div className="max-w-2xl mx-auto w-full">
        <p className="section-label mb-2">Карточка предприятия</p>
        <h1 className="font-display text-2xl text-bordeaux mb-2">Реквизиты обжарщика</h1>
        <p className="text-sm text-bordeaux-dim mb-8">
          Реквизиты и контакты вашей ростерии — их видит администратор платформы в реестре партнёров.
        </p>
        {roasterId ? (
          <PartnerProfileManager kind="roastery" partnerRef={roasterId} />
        ) : (
          <p className="text-sm text-bordeaux-dim">Аккаунт не привязан к обжарщику — карточка недоступна.</p>
        )}
        <Link
          href="/dashboard/roaster"
          className="text-sm text-bordeaux underline underline-offset-2 hover:text-bordeaux mt-8 inline-block"
        >
          ← Лоты
        </Link>
      </div>
    </main>
  );
}
