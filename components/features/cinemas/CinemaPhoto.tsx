'use client';

import { useState } from 'react';
import type { Cinema } from '@/lib/cinemas';
import { seedOf } from '@/components/features/home/HomeGroups';

const GENERIC = /^(cin[eé]mas?|cine|kino|multisala|multiplex|teatro|the|il|la|le|lo|di|de|del|du|al)$/i;

/** "The Space Cinema Odeon" → "SO", "Cinema Massimo" → "M". */
function initials(name: string) {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const own = words.filter((w) => !GENERIC.test(w));
  return (own.length ? own : words).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

// A Facebook page is not the cinema's logo.
const NOT_THEIRS = /(^|\.)(facebook|instagram|google|twitter|x|tripadvisor|wikipedia|linktr)\.\w+$/i;

/** The icon of the cinema's own website. Google's public icon service: free, no key. */
function logoOf(website: string | null) {
  if (!website) return null;
  try {
    const { hostname } = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`);
    return NOT_THEIRS.test(hostname) ? null : `https://www.google.com/s2/favicons?sz=128&domain=${hostname}`;
  } catch {
    return null;
  }
}

/**
 * The cinema's photo; else its logo; else its initials on a colour that is
 * always its own. Few cinemas have a freely licensed photo, most have a logo.
 */
export function CinemaPhoto({ cinema }: { cinema: Pick<Cinema, 'name' | 'image' | 'website'> }) {
  const [failed, setFailed] = useState<readonly string[]>([]);
  const photo = cinema.image?.replace('?width=1200', '?width=250') ?? null;
  const logo = logoOf(cinema.website);
  const src = [photo, logo].find((u) => u && !failed.includes(u));
  const isLogo = !!src && src === logo;
  const skip = () => src && setFailed((f) => [...f, src]);
  // A site without a proper icon answers with a 16px globe: initials look better.
  // Checked on mount too: on a server-drawn page it may load before React listens.
  const check = (el: HTMLImageElement | null) => {
    if (isLogo && el && el.naturalWidth > 0 && el.naturalWidth < 48) skip();
  };
  const hue = seedOf(cinema.name) % 360;
  return (
    <span
      aria-hidden
      className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-[10px] border border-white/10 text-base font-semibold tracking-tight text-white"
      style={{ background: isLogo ? '#fff' : `linear-gradient(150deg, hsl(${hue} 45% 32%), hsl(${(hue + 50) % 360} 50% 14%)) border-box` }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src}
          src={src}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={skip}
          ref={check}
          onLoad={(e) => check(e.currentTarget)}
          className={isLogo ? 'h-10 w-10 rounded-md object-contain' : 'h-full w-full object-cover'}
        />
      ) : (
        initials(cinema.name)
      )}
    </span>
  );
}
