'use client';

import { useStaffSession } from '@/lib/auth/staffSession';
import { PartnerBillingSection } from '@/components/partners/PartnerBillingSection';

// Раздел «Оплата участия» (0054) — кабинет кофейни. Только чтение: статусы
// счетов видны честно (просрочка считается на стороне БД), оплату отмечает
// администратор. Функции платформы неоплата не отключает — только бейдж.
export default function CafeBillingPage() {
  const { cafeId } = useStaffSession();

  if (!cafeId) {
    return <p className="text-sm text-bordeaux-dim">Аккаунт не привязан к кофейне — счета недоступны.</p>;
  }

  return (
    <>
      <p className="section-label mb-2">Оплата участия</p>
      <p className="text-xs text-bordeaux-dim mb-8">
        Участие в платформе — платное; первый тестовый месяц — условная оплата. Оплата банковским переводом,
        без эквайринга.
      </p>
      <PartnerBillingSection kind="cafe" partnerRef={cafeId} />
    </>
  );
}
