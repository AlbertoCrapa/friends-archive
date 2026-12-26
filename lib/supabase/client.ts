import { createBrowserClient } from '@supabase/ssr';
import { isWrite, noteWrite } from '@/lib/freshness';

/** Every change made from the browser passes here: the pages kept on the device are then out of date. */
const countingFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const request = input instanceof Request ? input : null;
  if (isWrite(request?.url ?? String(input), init?.method ?? request?.method ?? 'GET', response.ok)) noteWrite();
  return response;
};

/**
 * Browser-side Supabase client.
 * Use this in Client Components and client-side hooks only.
 * Never call createBrowserClient outside this file.
 */
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { fetch: countingFetch } }
  );
}
