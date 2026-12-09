import { BillingAdminScreen } from '@/components/admin/BillingAdminScreen';

// Экран «Биллинг» (0054) — кабинет администратора. Учёт оплаты участия
// без эквайринга: счета выставляет админ, оплату отмечает вручную.
export default function AdminBillingPage() {
  return (
    <>
      <p className="section-label mb-2">Биллинг</p>
      <p className="text-xs text-bordeaux-dim mb-8">
        Счета на участие за текущий период: выставление, отметка оплаты, отмена, история. Эквайринг не
        подключён — партнёры оплачивают переводом.
      </p>
      <BillingAdminScreen />
    </>
  );
}
