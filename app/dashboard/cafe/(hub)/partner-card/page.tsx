'use client';

import { useStaffSession } from '@/lib/auth/staffSession';
import { PartnerProfileManager } from '@/components/partners/PartnerProfileManager';

// Раздел «Карточка предприятия» (0053) — кабинет кофейни. Реквизиты и
// контакты точки: админ видит их в реестре партнёров, поэтому карточка
// должна быть заполнена (плашка заполненности считает обязательные поля).
export default function CafePartnerCardPage() {
  const { cafeId } = useStaffSession();

  if (!cafeId) {
    return <p className="text-sm text-bordeaux-dim">Аккаунт не привязан к кофейне — карточка недоступна.</p>;
  }

  return (
    <>
      <p className="section-label mb-2">Карточка предприятия</p>
      <p className="text-xs text-bordeaux-dim mb-8">
        Реквизиты и контакты вашей кофейни — их видит администратор платформы в реестре партнёров.
      </p>
      <PartnerProfileManager kind="cafe" partnerRef={cafeId} />
    </>
  );
}
