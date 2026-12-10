'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  hasSeenLoyaltyFirstVisit,
  isNewGuestAccount,
  markLoyaltyFirstVisitSeen,
  shouldOpenLoyaltyFirst,
} from '@/lib/auth/firstLogin';
import type { ProfileRole } from '@/lib/types/database';

// Одноразовый маршрут первого входа нового гостя:
//  * открыл /loyalty (после регистрации/входа по дефолту) — запоминаем показ;
//  * попал на /journey (например, после первой дегустации с QR-паспорта) или
//    на промежуточную главную «/» — сразу открываем /loyalty вместо карты
//    путешествий. Повторные входы и аккаунты старше 7 дней не затрагиваются.
export function FirstLoginLoyaltyRedirect({
  userId,
  role,
  createdAt,
}: {
  userId: string | null;
  role: ProfileRole | null;
  createdAt: string | null;
}) {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!userId || role !== 'enthusiast' || !isNewGuestAccount(createdAt)) return;
    if (pathname === '/loyalty') {
      if (!hasSeenLoyaltyFirstVisit(userId)) markLoyaltyFirstVisitSeen(userId);
      return;
    }
    if ((pathname === '/journey' || pathname === '/') && shouldOpenLoyaltyFirst(userId, createdAt)) {
      markLoyaltyFirstVisitSeen(userId);
      router.replace('/loyalty');
    }
  }, [userId, role, createdAt, pathname, router]);

  return null;
}
