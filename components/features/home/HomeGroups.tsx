'use client';

import Link from 'next/link';
import { PeekLink } from '@/components/ui/peek-link';
import { motion } from 'framer-motion';
import { Clock, Crown, Lock, Plus } from 'lucide-react';
import { safeImageUrl } from '@/lib/utils';
import type { MediaType } from '@/types';

const EASE = [0.22, 1, 0.36, 1] as const;
const TYPES: MediaType[] = ['movie', 'tv_series', 'book', 'video_game'];

export interface HomeGroup {
  id: string;
  name: string;
  description: string | null;
  visibility: 'public' | 'private';
  isOwner: boolean;
  itemCount: number;
  members: string[];
  typeCounts: Record<MediaType, number>;
  /** Newest first, provider image links. */
  covers: string[];
  latest: string | null;
}

/** A stable number per group: everything a card varies by comes from it. */
export function seedOf(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

// Four ways to lay a group's newest covers on the table: x, y (% of the card),
// degrees, scale. Front cover last. With its own covers and its own tint, no two
// cards look alike, and each one is always the same card.
const LAYOUTS: [number, number, number, number][][] = [
  [[34, 7, -12, 0.92], [50, 4, 0, 0.96], [66, 7, 12, 1]], // a fan
  [[80, 5, 4, 0.9], [51, 5, -2, 0.9], [22, 5, 3, 0.94]], // side by side
  [[22, 10, -7, 0.78], [78, 10, 7, 0.78], [50, 4, 0, 1.06]], // one in front
  [[82, -4, 9, 0.95], [63, 2, 5, 0.95], [43, 7, -2, 0.98]], // sliding off the edge
];

/** No covers yet: the app's two rings, as many as there are members, drawn from the seed. */
function Rings({ seed, count }: { seed: number; count: number }) {
  const n = Math.min(Math.max(count, 2), 6);
  const hue = seed % 360;
  return (
    <svg viewBox="0 0 280 200" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice" aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <circle
          key={i}
          cx={215 - i * (24 + (seed % 14))}
          cy={62 + Math.sin(seed + i * 1.7) * 26}
          r={44 + ((seed >> i) % 18)}
          fill="none"
          strokeWidth={7}
          stroke={`hsl(${(hue + i * 24) % 360} 75% 66%)`}
          strokeOpacity={0.75}
        />
      ))}
    </svg>
  );
}

const CARD = 'group relative flex h-[16rem] flex-col justify-end overflow-hidden rounded-[var(--radius-lg,16px)] p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50/80';

function GroupCard({ g }: { g: HomeGroup }) {
  const seed = seedOf(g.id);
  const covers = g.covers.map(safeImageUrl).filter((c): c is string => !!c).slice(0, 3);
  const total = TYPES.reduce((n, t) => n + (g.typeCounts[t] ?? 0), 0);
  // Fewer covers use the front places of the layout.
  const places = LAYOUTS[seed % LAYOUTS.length].slice(3 - covers.length);

  return (
    <PeekLink href={`/groups/${g.id}`} peek={{ title: g.name, description: g.description, members: g.members, visibility: g.visibility }} className={`${CARD} border border-white/10`} style={{ background: `linear-gradient(150deg, hsl(${seed % 360} 45% 26%), hsl(${(seed + 50) % 360} 50% 11%)) border-box` }}>
      {/* The newest cover, blurred, lights the card in the group's own colours. */}
      {covers[0] && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={covers[0]} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full scale-150 object-cover opacity-55 blur-2xl saturate-150" />
      )}
      {covers.length === 0 && <Rings seed={seed} count={g.members.length} />}
      {/* Newest title in front. */}
      {covers.map((_, i) => covers[covers.length - 1 - i]).map((src, i) => {
        const [x, y, deg, scale] = places[i];
        return (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={src}
            src={src}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            style={{ left: `${x}%`, top: `${y}%`, rotate: `${deg}deg`, scale }}
            className="absolute aspect-[2/3] w-[5.25rem] -translate-x-1/2 rounded-[var(--radius-sm)] object-cover shadow-[0_10px_28px_rgba(0,0,0,0.55)] ring-1 ring-white/15 transition-transform duration-500 ease-out motion-safe:group-hover:-translate-y-1.5"
          />
        );
      })}
      <span className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/75 via-40% to-transparent to-70%" aria-hidden />

      <span className="relative">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-lg font-semibold leading-tight tracking-tight text-white">{g.name}</span>
          {g.isOwner && <Crown className="h-3.5 w-3.5 shrink-0 text-warn-300" aria-label="You own it" />}
          {g.visibility === 'private' && <Lock className="h-3.5 w-3.5 shrink-0 text-stone-200" aria-label="Private" />}
        </span>
        <span className="mt-0.5 block truncate text-[13px] text-stone-200">
          {g.latest ? `Latest: ${g.latest}` : 'Nothing here yet, add the first title'}
        </span>
        <span className="mt-2.5 flex items-center justify-between gap-3 text-[13px] text-stone-200">
          <span className="tabular-nums">{g.itemCount} {g.itemCount === 1 ? 'title' : 'titles'}</span>
          <span className="flex items-center" role="img" aria-label={`${g.members.length} ${g.members.length === 1 ? 'member' : 'members'}: ${g.members.join(', ')}`}>
            {g.members.slice(0, 4).map((name) => (
              <span key={name} className="-ml-1.5 grid h-6 w-6 place-items-center rounded-full border border-black/60 text-[10px] font-semibold uppercase text-white" style={{ background: `hsl(${seedOf(name) % 360} 45% 38%)` }}>
                {name[0]}
              </span>
            ))}
            {g.members.length > 4 && <span className="ml-1.5 tabular-nums">+{g.members.length - 4}</span>}
          </span>
        </span>
        <span className="mt-2.5 flex h-1 gap-0.5 overflow-hidden rounded-full bg-white/15" aria-hidden>
          {TYPES.map((t) => total > 0 && g.typeCounts[t] > 0 && <span key={t} style={{ width: `${(g.typeCounts[t] / total) * 100}%`, background: `var(--chart-${t})` }} />)}
        </span>
      </span>
    </PeekLink>
  );
}

/** On a row of its own a card would be mostly empty: there it is a low strip, the row's full width. */
const STRIP = {
  sm: { cell: 'sm:max-lg:col-span-full', card: 'sm:max-lg:h-auto sm:max-lg:flex-row sm:max-lg:items-center sm:max-lg:justify-start sm:max-lg:gap-4' },
  lg: { cell: 'lg:col-span-full', card: 'lg:h-auto lg:flex-row lg:items-center lg:justify-start lg:gap-4' },
};

function PlainCard({ href, icon, title, note, className = '' }: { href: string; icon: React.ReactNode; title: string; note: string; className?: string }) {
  return (
    <Link href={href} className={`${CARD} border border-dashed border-stone-700 transition-colors hover:border-stone-500 hover:bg-stone-900/60 ${className}`}>
      <span className="mb-auto grid h-11 w-11 place-items-center rounded-full bg-stone-800 text-stone-100">{icon}</span>
      <span className="min-w-0">
        <span className="block truncate text-lg font-semibold leading-tight tracking-tight text-stone-100">{title}</span>
        <span className="mt-0.5 block text-[13px] text-stone-400">{note}</span>
      </span>
    </Link>
  );
}

/** Your groups. Each card is made of what the group keeps, so you know it before you read it. */
export function HomeGroups({ groups, pending, atLimit }: { groups: HomeGroup[]; pending: { id: string; name: string }[]; atLimit: boolean }) {
  // Two columns, then three (the grid below): does "New group" start a row alone?
  const before = groups.length + pending.length;
  const strips = before === 0 ? [] : [...(before % 2 === 0 ? [STRIP.sm] : []), ...(before % 3 === 0 ? [STRIP.lg] : [])];
  const cards: { key: string; node: React.ReactNode; cell?: string }[] = [
    ...groups.map((g) => ({ key: g.id, node: <GroupCard g={g} /> })),
    ...pending.map((p) => ({ key: p.id, node: <PlainCard href={`/groups/${p.id}`} icon={<Clock className="h-5 w-5" />} title={p.name} note="Waiting for approval" /> })),
    ...(atLimit ? [] : [{ key: 'new', cell: strips.map((s) => s.cell).join(' '), node: <PlainCard className={strips.map((s) => s.card).join(' ')} href="/groups/new" icon={<Plus className="h-5 w-5" />} title="New group" note="Start an archive with friends" /> }]),
  ];
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold tracking-tight text-stone-50">Your groups</h2>
      {/* A swipeable row on a phone, a grid where there is room. */}
      <ul className="-mx-6 flex snap-x snap-mandatory gap-3 swipe-row overflow-x-auto overflow-y-hidden scroll-px-6 px-6 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-3 [&::-webkit-scrollbar]:hidden">
        {cards.map(({ key, node, cell = '' }, i) => (
          <motion.li key={key} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: Math.min(i, 6) * 0.04, ease: EASE }} className={`w-[17.5rem] shrink-0 snap-start sm:w-auto ${cell}`}>
            {node}
          </motion.li>
        ))}
      </ul>
    </section>
  );
}
