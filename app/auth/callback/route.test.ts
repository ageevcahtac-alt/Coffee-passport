import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

describe('callback behind Nginx', () => {
  it.each(['coffeepassport.ru', '147.45.102.186'])(
    'keeps an invalid callback on public host %s', async host => {
      const response = await GET(new NextRequest('https://localhost:3000/auth/callback', { headers: { host } }));
      const location = new URL(response.headers.get('location')!);
      expect(location.origin).toBe(`https://${host}`);
      expect(location.pathname).toBe('/auth/login');
    },
  );
  it('does not trust an arbitrary Host header', async () => {
    const response = await GET(new NextRequest('http://localhost:3000/auth/callback', { headers: { host: 'attacker.example' } }));
    expect(new URL(response.headers.get('location')!).origin).toBe('http://localhost:3000');
  });

  it.each([
    ['новый гость → /loyalty', new Date().toISOString(), 'enthusiast', '/loyalty'],
    ['старый гость → / без изменений', '2026-01-01T00:00:00.000Z', 'enthusiast', '/'],
    ['новый staff → / (кабинет по роли на клиенте)', new Date().toISOString(), 'barista', '/'],
  ])('первый вход после подтверждения почты: %s', async (_label, createdAt, role, expectedPath) => {
    const { createClient } = await import('@/lib/supabase/server');
    vi.mocked(createClient).mockReturnValueOnce({
      auth: {
        exchangeCodeForSession: async () => ({
          data: { user: { id: 'u-1', created_at: createdAt } },
          error: null,
        }),
      },
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role }, error: null }) }) }),
      }),
    } as never);

    const response = await GET(
      new NextRequest('https://coffeepassport.ru/auth/callback?code=abc', { headers: { host: 'coffeepassport.ru' } })
    );
    const location = new URL(response.headers.get('location')!);
    expect(location.origin).toBe('https://coffeepassport.ru');
    expect(location.pathname).toBe(expectedPath);
  });
});
