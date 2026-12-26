import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { cache } from 'react';

/**
 * The signed-in user, once per request. The token's signature is checked here
 * with Supabase's public key, so it costs no trip to the Auth server. A session
 * revoked elsewhere stays good until its token expires (an hour at most), the
 * same as for the database itself; the admin check asks Auth for real.
 */
export const getUser = cache(async (): Promise<{ id: string; email?: string } | null> => {
  const supabase = await createClient();
  const claims = (await supabase.auth.getClaims()).data?.claims;
  return claims ? { id: claims.sub, email: claims.email } : null;
});

/**
 * Server-side Supabase client.
 * Use this in Server Components, Server Actions, and Route Handlers.
 * Reads the session from cookies — call once per request, do not reuse across requests.
 * Never call createServerClient outside this file.
 */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            // The `setAll` method is called from a Server Component.
            // This can be ignored if middleware refreshes user sessions.
          }
        },
      },
    }
  );
}
