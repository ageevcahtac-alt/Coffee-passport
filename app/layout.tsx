import type { Metadata, Viewport } from 'next';
import { Fraunces, Inter, IBM_Plex_Mono } from 'next/font/google';
import { DevRoleSwitcher } from '@/components/dev/DevRoleSwitcher';
import { ServiceWorkerRegister } from '@/components/pwa/ServiceWorkerRegister';
import { ChunkReloadGuard } from '@/components/shared/ChunkReloadGuard';
import './globals.css';

const display = Fraunces({
  subsets: ['latin'],
  variable: '--font-display',
  weight: ['400', '500', '600'],
  style: ['normal', 'italic'],
});

const body = Inter({
  subsets: ['latin'],
  variable: '--font-body',
  weight: ['400', '500', '600'],
});

const mono = IBM_Plex_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  weight: ['400', '500'],
});

export const metadata: Metadata = {
  title: 'Coffee Passport',
  description: 'Scan coffee. Remember what you drink. Build your personal coffee taste.',
  // PWA: иконки берутся из file-conventions app/icon.svg + app/apple-icon.png,
  // манифест — из app/manifest.ts. appleWebApp включает режим «как приложение»
  // на iOS (standalone без адресной строки).
  appleWebApp: {
    capable: true,
    title: 'Кофейный паспорт',
    statusBarStyle: 'default',
  },
};

// theme_color — тёплый серо-коричневый #6E5F54, в цвет основного текста
// («Палитра v2»; рамка окна standalone/сплэш; см. app/manifest.ts).
export const viewport: Viewport = {
  themeColor: '#6E5F54',
};

// Deliberately minimal: fonts + shell only. The auth-aware Navbar lives in
// app/(site)/layout.tsx so it doesn't double up with the dashboard's own
// header (app/dashboard/layout.tsx), which both nest under this root.
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ru" className={`${display.variable} ${body.variable} ${mono.variable}`}>
      <body>
        {children}
        {process.env.NEXT_PUBLIC_PILOT_DEMO_ENABLED === 'true' && <DevRoleSwitcher />}
        <ChunkReloadGuard />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
