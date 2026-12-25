import type { SupabaseFootprint } from '@/lib/usage/supabase';

/** The free plan's own limits, measured from inside the database. */
export function SupabaseMeters({ footprint }: { footprint: SupabaseFootprint }) {
  return (
    <section className="rounded-[var(--radius-lg)] border border-white/[0.07] bg-stone-900 p-4 sm:p-5">
      <h2 className="text-[15px] font-semibold text-stone-50">Supabase free plan</h2>
      {!footprint.ready ? (
        <p className="mt-2 text-sm text-stone-300">Run docs/migrations/2026-09-22_supabase_footprint.sql to see how much is used.</p>
      ) : (
        <div className="mt-4 space-y-4">
          {footprint.meters.map((m) => (
            <div key={m.id}>
              <p className="flex justify-between text-sm text-stone-200">
                <span>{m.label}</span>
                <span className="tabular-nums">{m.usedLabel} of {m.limitLabel}</span>
              </p>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-800" role="img" aria-label={`${m.label}: ${Math.round(m.percent ?? 0)}% used`}>
                <div className={`h-full rounded-full ${(m.percent ?? 0) >= 90 ? 'bg-red-400' : (m.percent ?? 0) >= 70 ? 'bg-warn-400' : 'bg-amber-500'}`} style={{ width: `${Math.max(m.percent ?? 0, m.used ? 1 : 0)}%` }} />
              </div>
              <p className="mt-1 text-[13px] text-stone-400">{m.caption}</p>
            </div>
          ))}
          {footprint.tables.length > 0 && <p className="text-[13px] text-stone-400">Biggest tables: {footprint.tables.slice(0, 4).map((t) => `${t.name} ${t.label}`).join(', ')}</p>}
        </div>
      )}
    </section>
  );
}
