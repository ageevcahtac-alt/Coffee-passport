import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { safeNextPath } from '@/lib/auth/safeRedirect';
import { isNewGuestAccount } from '@/lib/auth/firstLogin';
import { isStaffRole } from '@/lib/auth/cabinet';
import type { ProfileRole } from '@/lib/types/database';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  // Next.js may expose localhost as request.url behind the production proxy.
  // Nginx overwrites Host and X-Forwarded-Proto; restrict production hosts.
  const host = request.headers.get('host');
  const publicHosts = new Set(['coffeepassport.ru', '147.45.102.186']);
  const origin = host && publicHosts.has(host)
    ? `https://${host}`
    : new URL(request.url).origin;
  const code = searchParams.get('code');
  let next = safeNextPath(searchParams.get('next'));

  if (code) {
    const supabase = createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // Первый вход нового гостя после подтверждения почты — сразу в «Лояльность»,
      // минуя промежуточную главную и «карту путешествий» (явный next сохраняется).
      if (next === '/' && data.user && isNewGuestAccount(data.user.created_at)) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', data.user.id)
          .maybeSingle();
        const role = (profile?.role as ProfileRole | undefined) ?? 'enthusiast';
        if (!isStaffRole(role)) next = '/loyalty';
      }
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  return NextResponse.redirect(
    `${origin}/auth/login?error=${encodeURIComponent('That login link is invalid or expired.')}`
  );
}
