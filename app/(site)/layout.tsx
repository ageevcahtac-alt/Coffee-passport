import { Navbar } from '@/components/shared/Navbar';
import { InstallBanner } from '@/components/pwa/InstallBanner';
import { FirstLoginLoyaltyRedirect } from '@/components/site/FirstLoginLoyaltyRedirect';
import { getSiteSession } from '@/lib/auth/siteSession';
import { CurrentUserProvider } from '@/lib/auth/currentUser';

export default async function SiteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSiteSession();

  return (
    <CurrentUserProvider authUserId={session?.userId ?? null}>
      <Navbar session={session ? { role: session.role } : null} />
      <FirstLoginLoyaltyRedirect
        userId={session?.userId ?? null}
        role={session?.role ?? null}
        createdAt={session?.createdAt ?? null}
      />
      {children}
      <InstallBanner />
    </CurrentUserProvider>
  );
}