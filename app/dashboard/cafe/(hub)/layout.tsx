'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getCoffeeShopById } from '@/lib/data/coffeeShops';
import { useStaffSession } from '@/lib/auth/staffSession';

const TABS = [
  { href: '/dashboard/cafe', label: 'Меню зерна' },
  { href: '/dashboard/cafe/orders', label: 'Заказы в ростерию' },
  { href: '/dashboard/cafe/analytics', label: 'Отзывы гостей' },
  { href: '/dashboard/cafe/ratings', label: 'Рейтинг' },
  { href: '/dashboard/cafe/team', label: 'Команда / Персонал' },
  { href: '/dashboard/cafe/loyalty', label: 'Лояльность' },
  { href: '/dashboard/cafe/anomalies', label: 'Аномалии' },
  { href: '/dashboard/cafe/map-profile', label: 'Профиль на карте' },
  { href: '/dashboard/cafe/equipment', label: 'Оборудование' },
  { href: '/dashboard/cafe/partner-card', label: 'Карточка предприятия' },
  { href: '/dashboard/cafe/billing', label: 'Оплата участия' },
] as const;

export default function CafeHubLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { cafeId } = useStaffSession();
  const shop = cafeId ? getCoffeeShopById(cafeId) : undefined;

  return (
    <main className="min-h-dvh px-6 py-16">
      <div className="max-w-2xl mx-auto w-full">
        <div className="flex items-start justify-between gap-4 mb-8">
          <div>
            <p className="text-xs uppercase tracking-widest2 text-bordeaux-dim font-body mb-2">
              {shop ? `${shop.name} · ${shop.city}` : 'Кофейня'}
            </p>
            <h1 className="font-display text-3xl text-bordeaux">Кабинет кофейни</h1>
          </div>
          <Link
            href="/map"
            className="text-xs text-bordeaux-dim underline underline-offset-2 hover:text-bordeaux shrink-0 mt-1"
          >
            🗺️ Карта кофеен
          </Link>
        </div>

        <nav className="flex gap-1 border-b border-powder-line mb-10 overflow-x-auto">
          {TABS.map((tab) => {
            // Exact match for the root tab; nested pages (e.g. /orders/new)
            // keep their parent tab highlighted.
            const active =
              tab.href === pathname || (tab.href !== '/dashboard/cafe' && pathname.startsWith(`${tab.href}/`));
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`shrink-0 px-4 py-3 text-sm font-body border-b-2 -mb-px transition-colors
                            ${active
                              ? 'border-coral text-bordeaux font-medium'
                              : 'border-transparent text-bordeaux-dim hover:text-bordeaux'}`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>

        {children}
      </div>
    </main>
  );
}
