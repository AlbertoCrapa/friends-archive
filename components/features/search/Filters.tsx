'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, Film, Gamepad2, LayoutGrid, SlidersHorizontal, Tv, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ChoiceChip } from '@/components/micro/ChoiceChip';
import type { SearchKind } from '@/lib/search';

const EASE = [0.22, 1, 0.36, 1] as const;
export const KINDS = [
  { value: 'all', label: 'All', Icon: LayoutGrid },
  { value: 'movie', label: 'Films', Icon: Film },
  { value: 'tv_series', label: 'Series', Icon: Tv },
  { value: 'video_game', label: 'Games', Icon: Gamepad2 },
  { value: 'book', label: 'Books', Icon: BookOpen },
  { value: 'person', label: 'People', Icon: Users },
] as const satisfies readonly { value: SearchKind; label: string; Icon: unknown }[];

/** What to look for. Six equal tiles: all of them on screen, however narrow it is. */
export function KindTiles({ value, onChange }: { value: SearchKind; onChange: (kind: SearchKind) => void }) {
  return (
    <div role="group" aria-label="What to search" className="grid grid-cols-6 gap-1 rounded-[var(--radius-lg)] bg-stone-900 p-1 sm:max-w-xl">
      {KINDS.map(({ value: kind, label, Icon }) => (
        <button
          key={kind}
          type="button"
          aria-pressed={kind === value}
          onClick={() => onChange(kind)}
          className="relative flex h-14 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-[var(--radius-md)] text-xs font-medium text-stone-400 transition-colors hover:text-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50/70 aria-pressed:text-stone-900"
        >
          {kind === value && <motion.span layoutId="search-kind" transition={{ duration: 0.3, ease: EASE }} className="absolute inset-0 rounded-[inherit] bg-stone-50" />}
          <Icon className="relative h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden />
          <span className="relative">{label}</span>
        </button>
      ))}
    </div>
  );
}

export interface FilterGroup {
  label: string;
  options: { value: string; label: string }[];
  chosen: string[];
  onChange: (chosen: string[]) => void;
  /** Exactly one, the first being the usual (the order). Otherwise any number, none meaning all. */
  one?: boolean;
}

/** One button; its choices open in place, all in sight. What is on stays readable, and removable, when it is closed. */
export function Filters({ groups, count }: { groups: FilterGroup[]; count: string }) {
  const [open, setOpen] = useState(false);
  const useful = groups.filter((g) => g.options.length > 1);
  const on = useful.flatMap((g) => g.chosen.filter((v) => !(g.one && v === g.options[0].value)).map((v) => ({ g, v, label: g.options.find((o) => o.value === v)?.label ?? v })));
  const clear = () => useful.forEach((g) => g.onChange(g.one ? [g.options[0].value] : []));
  if (useful.length === 0) return null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" className="min-h-10 gap-2" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <SlidersHorizontal className="h-3.5 w-3.5" /> {open ? 'Hide filters' : 'Filter'}
        </Button>
        {!open && on.map(({ g, v, label }) => (
          <Button key={g.label + v} variant="outline" size="sm" className="min-h-10 gap-1.5" aria-label={`Remove ${label}`} onClick={() => g.onChange(g.one ? [g.options[0].value] : g.chosen.filter((x) => x !== v))}>
            {label} <X className="h-3.5 w-3.5 text-stone-400" />
          </Button>
        ))}
        {on.length > 0 && <Button variant="ghost" size="sm" className="min-h-10" onClick={clear}>Clear</Button>}
        <span aria-live="polite" className="ml-auto text-[13px] text-stone-400">{count}</span>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: EASE }} className="overflow-hidden">
            <div className="grid gap-5 rounded-[var(--radius-lg)] border border-white/[0.07] bg-stone-900 p-4 sm:grid-cols-2 sm:gap-x-8">
              {useful.map((g) => (
                <div key={g.label} role="group" aria-label={g.label} className="space-y-2">
                  <p className="text-[13px] font-medium text-stone-300">{g.label}</p>
                  <div className="flex flex-wrap gap-2">
                    {g.options.map((o) => {
                      const active = g.chosen.includes(o.value);
                      return <ChoiceChip key={o.value} on={active} onPress={() => g.onChange(g.one ? [o.value] : active ? g.chosen.filter((x) => x !== o.value) : [...g.chosen, o.value])}>{o.label}</ChoiceChip>;
                    })}
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
