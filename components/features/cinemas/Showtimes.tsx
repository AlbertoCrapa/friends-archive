'use client';

import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import type { Film } from '@/lib/cinemas';

const EASE = [0.22, 1, 0.36, 1] as const;

/** Written by hand, not in the reader's locale: the server and the phone must draw the same text. */
const dayLabel = (day: string, today: string) => {
  const d = new Date(`${day}T12:00:00Z`);
  const ahead = Math.round((d.getTime() - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  if (ahead === 0) return 'Today';
  if (ahead === 1) return 'Tomorrow';
  return `${d.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })} ${d.getUTCDate()}`;
};

/** `now` is Italian local time like WebTic's own ("2026-12-26T16:50:00"), taken once by the page. */
export function Showtimes({ films, now }: { films: Film[]; now: string }) {
  const today = now.slice(0, 10);

  // Upcoming shows only, grouped day → film.
  const byDay = useMemo(() => {
    const days = new Map<string, Film[]>();
    for (const f of films) {
      for (const s of f.shows) {
        if (s.start < now) continue;
        const day = s.start.slice(0, 10);
        const list = days.get(day) ?? [];
        let film = list.find((x) => x.eventId === f.eventId);
        if (!film) list.push((film = { ...f, shows: [] }));
        film.shows.push(s);
        days.set(day, list);
      }
    }
    return [...days.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [films, now]);

  const [day, setDay] = useState(byDay[0]?.[0]);
  if (byDay.length === 0) {
    return <p className="text-sm text-stone-400">No more shows listed this week.</p>;
  }
  const current = byDay.find(([d]) => d === day)?.[1] ?? byDay[0][1];

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Day" className="swipe-row -mx-1 flex scroll-px-1 gap-1 overflow-x-auto overflow-y-hidden px-1 pb-1">
        {byDay.map(([d]) => (
          <button
            key={d}
            role="tab"
            aria-selected={d === day}
            onClick={() => setDay(d)}
            className="relative min-h-11 shrink-0 rounded-full px-4 text-sm font-medium text-stone-300 aria-selected:text-stone-900"
          >
            {d === day && (
              <motion.span layoutId="day-pill" transition={{ duration: 0.35, ease: EASE }} className="absolute inset-0 rounded-full bg-stone-50" />
            )}
            <span className="relative">{dayLabel(d, today)}</span>
          </button>
        ))}
      </div>

      <ul className="space-y-3">
        {current
          .sort((a, b) => a.shows[0].start.localeCompare(b.shows[0].start))
          .map((f) => (
            <li key={f.eventId} className="flex gap-3 rounded-[var(--radius-md)] border border-stone-800 bg-stone-900/40 p-3">
              {f.poster && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={f.poster} alt="" loading="lazy" className="h-24 w-16 shrink-0 rounded object-cover bg-stone-800" />
              )}
              <div className="min-w-0 flex-1 space-y-2">
                <div>
                  <h3 className="font-medium leading-tight text-stone-100">{f.title}</h3>
                  <p className="text-xs text-stone-500">
                    {[f.originalTitle && f.originalTitle.toLowerCase() !== f.title.toLowerCase() ? f.originalTitle : null, f.year, f.duration]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                {f.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {f.tags.map((t) => (
                      <span key={t} className="rounded border border-stone-700 px-1.5 py-0.5 text-[11px] text-stone-300">{t}</span>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {f.shows.map((s) => (
                    <a
                      key={s.performanceId}
                      href={s.buyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 flex-col justify-center rounded-[var(--radius-sm)] border border-stone-700 px-3 text-center hover:border-[#4fadff] hover:bg-[#4fadff]/10 transition-colors"
                    >
                      <span className="text-sm font-semibold tabular-nums text-stone-50">{s.start.slice(11, 16)}</span>
                      {s.screen && <span className="text-[11px] text-stone-400">{s.screen}</span>}
                    </a>
                  ))}
                </div>
              </div>
            </li>
          ))}
      </ul>
      <p className="text-xs text-stone-500">Times and tickets from WebTic. Buying asks you to sign in to WebTic.</p>
    </div>
  );
}
