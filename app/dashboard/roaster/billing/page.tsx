'use client';

import Link from 'next/link';
import { useStaffSession } from '@/lib/auth/staffSession';
import { PartnerBillingSection } from '@/components/partners/PartnerBillingSection';

// Раздел «Оплата участия» (0054) — кабинет обжарщика. См. аналог кофейни:
// app/dashboard/cafe/(hub)/billing/page.tsx.
export default function RoasterBillingPage() {
  const { roasterId } = useStaffSession();

  return (
    <main className="min-h-dvh px-6 py-16">
      <div className="max-w-2xl mx-auto w-full">
        <p className="section-label mb-2">Оплата участия</p>
        <h1 className="font-display text-2xl text-bordeaux mb-2">Счета за участие</h1>
        <p className="text-sm text-bordeaux-dim mb-8">
          Участие в платформе — платное; первый тестовый месяц — условная оплата. Оплата банковским переводом,
          без эквайринга.
        </p>
        {roasterId ? (
          <PartnerBillingSection kind="roastery" partnerRef={roasterId} />
        ) : (
          <p className="text-sm text-bordeaux-dim">Аккаунт не привязан к обжарщику — счета недоступны.</p>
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
