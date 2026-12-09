'use client';

import Link from 'next/link';
import { useShopCheckins } from '@/lib/data/useShopCheckins';
import { CoffeeReviewCard } from '@/components/cafe/CoffeeReviewCard';
import { ServiceReviewCard } from '@/components/cafe/ServiceReviewCard';

// Just a live preview — the newest one or two reviews per category, not
// the whole history (that's app/dashboard/cafe/(hub)/analytics/page.tsx,
// linked below, with pagination + filtering by barista/lot/date). Keeping
// this scoped is what keeps the dashboard home readable once a shop has
// hundreds of reviews instead of a handful.
const PREVIEW_LIMIT = 2;

// Guest feedback splits into two audiences from one shared record: coffee
// impressions (rating, liked/disliked, notes) that the roaster also cares
// about, and staff impressions (barista rating/note) that stay shop-only.
// Both read the same TastingRecord — see lib/types/coffee.ts — just slice
// different fields.
export function GuestFeedback({ shopId }: { shopId: string }) {
  const { records, loading } = useShopCheckins(shopId);
  const shopRecords = [...records].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const coffeeFeed = shopRecords.slice(0, PREVIEW_LIMIT);
  const staffFeed = shopRecords.filter((record) => record.baristaRating > 0).slice(0, PREVIEW_LIMIT);

  return (
    <section className="mb-12">
      <p className="section-label mb-4">Свежие отзывы гостей</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-md border border-powder-line bg-surface p-5">
          <div className="flex items-baseline justify-between mb-1">
            <h3 className="font-body font-medium text-sm text-bordeaux">☕ Кофе и экстракция</h3>
          </div>
          <p className="text-[11px] uppercase tracking-widest2 text-bordeaux-dim mb-4">
            Видит кофейня и обжарщик
          </p>
          {loading ? (
            <p className="text-sm text-bordeaux-dim mb-4">Загрузка отзывов…</p>
          ) : coffeeFeed.length === 0 ? (
            <p className="text-sm text-bordeaux-dim mb-4">Пока нет отзывов о кофе.</p>
          ) : (
            <div className="flex flex-col gap-4 mb-4">
              {coffeeFeed.map((record) => (
                <CoffeeReviewCard key={record.id} record={record} allRecords={records} shopId={shopId} />
              ))}
            </div>
          )}
          <Link
            href="/dashboard/cafe/analytics?tab=coffee"
            className="text-xs text-bordeaux underline underline-offset-2 hover:text-bordeaux"
          >
            Посмотреть все отзывы о кофе →
          </Link>
        </div>

        <div className="rounded-md border border-powder-line bg-surface p-5">
          <div className="flex items-baseline justify-between mb-1">
            <h3 className="font-body font-medium text-sm text-bordeaux">👤 Сервис и внешний вид</h3>
          </div>
          <p className="text-[11px] uppercase tracking-widest2 text-bordeaux mb-4">
            Видно только бариста и кофейне — обжарщику недоступно
          </p>
          {loading ? (
            <p className="text-sm text-bordeaux-dim mb-4">Загрузка отзывов…</p>
          ) : staffFeed.length === 0 ? (
            <p className="text-sm text-bordeaux-dim mb-4">Пока нет отзывов о сервисе.</p>
          ) : (
            <div className="flex flex-col gap-4 mb-4">
              {staffFeed.map((record) => (
                <ServiceReviewCard key={record.id} record={record} />
              ))}
            </div>
          )}
          <Link
            href="/dashboard/cafe/analytics?tab=service"
            className="text-xs text-bordeaux underline underline-offset-2 hover:text-bordeaux"
          >
            Посмотреть все отзывы о сервисе →
          </Link>
        </div>
      </div>
    </section>
  );
}
