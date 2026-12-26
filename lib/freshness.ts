// Pages you have opened stay on the device for a few minutes (staleTimes in
// next.config.ts), so going back to one costs no request. What you change
// yourself is written straight to Supabase, which Next knows nothing about:
// this counts those writes, and components/layout/RouteFreshness.tsx refreshes.

let writes = 0;
/** Writes the server's last answer is known to include. */
let seen = 0;
let asked = 0;

export const noteWrite = () => void (writes += 1);
export const pagesAreStale = () => writes > seen;
export const refreshAsked = () => void (asked = writes);
/** Only a landed refresh counts: one cut short by the next tap is asked again. */
export const refreshLanded = () => void (seen = asked);

/** A successful Supabase table write or RPC, as seen by the browser client's fetch. */
export function isWrite(url: string, method: string, ok: boolean): boolean {
  return ok && url.includes('/rest/v1/') && !['GET', 'HEAD'].includes(method.toUpperCase());
}
