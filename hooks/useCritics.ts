'use client';

import { useEffect, useState } from 'react';
import type { Critics } from '@/lib/ratings';

const TTL = 7 * 24 * 3600_000;
const NONE: Critics = { ratings: [], reviews: [] };

const keyOf = (id: string) => `fa:critics:${id}`;

function stored(id: string | null): Critics | null {
  if (typeof window === 'undefined' || !id?.startsWith('tmdb:')) return null;
  try {
    const cached = JSON.parse(localStorage.getItem(keyOf(id)) ?? 'null');
    return cached && Date.now() - cached.at < TTL ? cached.critics : null;
  } catch {
    return null;
  }
}

/** Scores, awards and reviews for one TMDB title. Kept a week on the device. */
export function useCritics(id: string | null): { critics: Critics; loading: boolean } {
  const [state, setState] = useState(() => ({ critics: stored(id) ?? NONE, loading: false }));
  useEffect(() => {
    if (!id?.startsWith('tmdb:')) return setState({ critics: NONE, loading: false });
    const cached = stored(id);
    if (cached) return setState({ critics: cached, loading: false });
    let live = true;
    setState({ critics: NONE, loading: true });
    fetch(`/api/ratings?id=${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? (r.json() as Promise<Critics>) : NONE))
      .catch(() => NONE)
      .then((critics) => {
        if (!live) return;
        setState({ critics, loading: false });
        // No scores can also mean the service was down: ask again next time.
        if (critics.ratings.length === 0) return;
        try {
          localStorage.setItem(keyOf(id), JSON.stringify({ at: Date.now(), critics }));
        } catch {}
      });
    return () => {
      live = false;
    };
  }, [id]);
  return state;
}
