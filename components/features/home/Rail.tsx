'use client';

import { useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Plus, RefreshCw } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { TitleSheet, useAddWork, type SheetGroup } from '@/components/features/home/TitleSheet';
import { CARD_W, type RailVariant } from '@/components/features/home/RailSkeleton';
import type { RailWork } from '@/lib/home';
import { cameBack } from '@/lib/cameBack';

export type RailGroup = SheetGroup;


const EASE = [0.22, 1, 0.36, 1] as const;

function QuickAdd({ work, groups, onAdd }: { work: RailWork; groups: RailGroup[]; onAdd: (g: RailGroup) => void }) {
  // Radix opens a menu on pointer DOWN, so a swipe that starts on the "+"
  // would pop it open mid-scroll. Opening on click instead: a click only
  // fires when the finger lifts where it landed, never at the end of a drag.
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
          aria-label={`Add ${work.title} to a group`}
          className="absolute bottom-2 right-2 grid h-9 w-9 place-items-center rounded-full bg-stone-950/75 text-stone-100 ring-1 ring-white/10 backdrop-blur transition-transform hover:scale-105 active:scale-95"
        >
          <Plus className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="truncate">Add “{work.title}” to…</DropdownMenuLabel>
        {groups.length === 0 ? (
          <DropdownMenuItem disabled>Create a group first</DropdownMenuItem>
        ) : (
          groups.map((g) => (
            <DropdownMenuItem key={g.id} onSelect={() => onAdd(g)} className="cursor-pointer">
              {g.name}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function Card({ work, variant, rank, dated }: { work: RailWork; variant: RailVariant; rank: number; dated: boolean }) {
  const landscape = variant === 'feature' || variant === 'wide';
  const src = landscape ? work.backdrop ?? work.image : work.image;
  return (
    <>
      <span
        className={`relative block overflow-hidden border border-white/[0.06] bg-stone-900 ${
          landscape ? 'aspect-video rounded-[var(--radius-lg,14px)]' : 'aspect-[2/3] rounded-[var(--radius-md)]'
        } ${variant === 'book' ? 'rounded-l-[3px] shadow-[inset_6px_0_8px_-4px_rgba(0,0,0,0.6)]' : ''} ${
          variant === 'ranked' ? 'ml-9 sm:ml-10' : ''
        }`}
      >
        {src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]" />
        )}
        {variant === 'book' && <span className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/50 to-transparent" />}
        {variant === 'wide' && (
          <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-3 pt-12">
            <span className="block truncate text-[15px] font-semibold text-white">{work.title}</span>
            {work.inGroup ? (
              <span className="block truncate text-xs text-stone-200">In {work.inGroup}</span>
            ) : work.tags && work.tags.length > 0 && (
              <span className="mt-1 flex flex-wrap gap-1">
                {work.tags.map((t) => (
                  <span key={t} className="rounded-full bg-white/10 px-1.5 py-px text-[10px] text-stone-200 ring-1 ring-white/10 backdrop-blur">
                    {t}
                  </span>
                ))}
              </span>
            )}
          </span>
        )}
        {work.badge && (
          <span
            title="Metacritic"
            className={`absolute left-2 top-2 grid h-7 min-w-7 place-items-center rounded-[6px] px-1 text-xs font-bold text-black ${
              Number(work.badge) >= 75 ? 'bg-emerald-400' : Number(work.badge) >= 50 ? 'bg-amber-300' : 'bg-red-400'
            }`}
          >
            {work.badge}
          </span>
        )}
        {work.provider && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={work.provider.logo} alt={work.provider.name} title={work.provider.name} className="absolute bottom-2 left-2 h-7 w-7 rounded-[7px] shadow-lg ring-1 ring-black/40" />
        )}
        {dated && work.when && (
          <span className="absolute bottom-2 left-2 rounded-[7px] bg-stone-50 px-2 py-1 text-[11px] font-semibold leading-none text-stone-900 shadow-lg">
            {shortDate(work.when)}
          </span>
        )}
        {variant === 'feature' && (
          <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-4 pt-16">
            <span className="mb-1.5 inline-block rounded-full bg-[#4fadff]/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#8ccaff] ring-1 ring-[#4fadff]/30">
              In cinemas
            </span>
            <span className="block text-lg font-semibold leading-tight text-white">{work.title}</span>
          </span>
        )}
      </span>
      {variant === 'ranked' && (
        <span
          aria-hidden
          className="pointer-events-none absolute -left-1 bottom-6 text-[5.5rem] font-black leading-none text-transparent [-webkit-text-stroke:2px_rgba(245,245,245,0.55)] tabular-nums"
        >
          {rank}
        </span>
      )}
      {variant !== 'feature' && variant !== 'wide' && (
        <span className={`mt-2 block ${variant === 'ranked' ? 'pl-9 sm:pl-10' : ''}`}>
          <span className="block truncate text-[13px] font-medium text-stone-100">{work.title}</span>
          {work.inGroup ? (
            <span className="block truncate text-xs text-stone-300">In {work.inGroup}</span>
          ) : dated && work.when ? (
            <span className="block text-xs text-stone-500">{new Date(`${work.when}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' })}</span>
          ) : work.because ? (
            <span className="line-clamp-2 text-xs text-stone-400">Because of {work.because}</span>
          ) : (
            work.year && <span className="block text-xs text-stone-500">{work.year}</span>
          )}
        </span>
      )}
    </>
  );
}

/** One work: press it for its sheet, or the "+" to add it straight away. */
export function WorkTile({ work, variant, rank = 0, dated = false, groups, onOpen, onAdd }: { work: RailWork; variant: RailVariant; rank?: number; dated?: boolean; groups: RailGroup[]; onOpen: () => void; onAdd: (g: RailGroup) => void }) {
  return (
    <>
      <button
        onClick={onOpen}
        className="group relative block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50/70 rounded-[var(--radius-md)]"
        aria-label={`Open ${work.title}`}
      >
        <Card work={work} variant={variant} rank={rank} dated={dated} />
      </button>
      {/* Sized like the image so the "+" sits on its corner, whatever the variant. */}
      <span className={`pointer-events-none absolute right-0 top-0 ${variant === 'feature' || variant === 'wide' ? 'aspect-video' : 'aspect-[2/3]'} ${variant === 'ranked' ? 'left-9 sm:left-10' : 'left-0'}`}>
        <span className="pointer-events-auto">
          <QuickAdd work={work} groups={groups} onAdd={onAdd} />
        </span>
      </span>
    </>
  );
}

/**
 * A horizontal row of works. Tapping one opens its sheet; the round "+" adds it
 * straight to a group. Adds go through the import runner, so the work is looked
 * up and filled in like a manual add, and nothing is ever duplicated.
 */
export function Rail({
  title,
  subtitle,
  works: latest,
  groups,
  userId,
  variant = 'poster',
  inCinemas = false,
  dated = false,
  setSize,
  leaveOnAdd = false,
  action,
}: {
  title: string;
  subtitle?: string;
  works: RailWork[];
  groups: RailGroup[];
  userId: string;
  variant?: RailVariant;
  /** Films in this rail are in cinemas now: their sheet shows nearby showtimes. */
  inCinemas?: boolean;
  /** An agenda: cards show their release date. */
  dated?: boolean;
  /** Show this many at a time, with a button for the next ones. */
  setSize?: number;
  /** A title leaves the rail as soon as it is added (one group's own rail). */
  leaveOnAdd?: boolean;
  /** Beside the arrows: the way to the whole list. */
  action?: ReactNode;
}) {
  // Back puts the page as it was: nothing slides in twice.
  const [still] = useState(cameBack);
  const addWork = useAddWork(userId);
  const scroller = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState<RailWork | null>(null);
  const [service, setService] = useState<string | null>(null);
  const [set, setSet] = useState(0);
  const [gone, setGone] = useState<string[]>([]);
  // Adding a title re-ranks the recommendations on the server. Keep the order
  // the page opened with, so only the added card moves; the next visit re-ranks.
  const [opened] = useState(latest);
  const works = leaveOnAdd && opened.length > 0 ? opened.filter((w) => !gone.includes(w.external_id)) : latest;
  if (works.length === 0) return null;
  const services = [...new Map(works.filter((w) => w.provider).map((w) => [w.provider!.name, w.provider!])).values()];

  function add(work: RailWork, group: RailGroup): boolean {
    // Not saved after all: the card comes back to its place.
    const started = addWork(work, group, (ok) => !ok && setGone((ids) => ids.filter((id) => id !== work.external_id)));
    if (started && leaveOnAdd) setGone((ids) => [...ids, work.external_id]);
    return started;
  }

  const page = (dir: 1 | -1) => scroller.current?.scrollBy({ left: dir * scroller.current.clientWidth * 0.85, behavior: 'smooth' });
  const shown = service ? works.filter((w) => w.provider?.name === service) : works;
  // The list can shrink under us (a title was just added): stay on a real set.
  const sets = setSize ? Math.ceil(shown.length / setSize) : 1;
  const current = Math.min(set, Math.max(0, sets - 1));
  const items =
    variant === 'ranked' ? shown.slice(0, 10) : setSize ? shown.slice(current * setSize, (current + 1) * setSize) : shown;

  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-stone-50">{title}</h2>
          {subtitle && <p className="text-[13px] text-stone-500">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {action}
          {sets > 1 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSet((current + 1) % sets);
                scroller.current?.scrollTo({ left: 0 });
              }}
            >
              <RefreshCw /> {current === sets - 1 ? 'Start over' : 'Show others'}
            </Button>
          )}
          {([-1, 1] as const).map((dir) => (
            <button
              key={dir}
              onClick={() => page(dir)}
              aria-label={dir < 0 ? 'Scroll back' : 'Scroll forward'}
              className="hidden h-9 w-9 place-items-center rounded-full border border-stone-800 text-stone-400 transition-colors hover:border-stone-600 hover:text-stone-100 sm:grid"
            >
              {dir < 0 ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          ))}
        </div>
      </div>

      {services.length > 1 && (
        <div className="-mx-6 swipe-row flex scroll-px-6 gap-1.5 overflow-x-auto overflow-y-hidden px-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {[null, ...services].map((p) => (
            <button
              key={p?.name ?? 'all'}
              onClick={() => {
                setService(p?.name ?? null);
                scroller.current?.scrollTo({ left: 0 });
              }}
              aria-pressed={service === (p?.name ?? null)}
              className="relative inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-stone-800 px-3 text-[13px] text-stone-300 transition-colors hover:border-stone-600 aria-pressed:border-transparent aria-pressed:text-stone-900"
            >
              {service === (p?.name ?? null) && <motion.span layoutId={`svc-${title}`} transition={{ duration: 0.3, ease: EASE }} className="absolute inset-0 rounded-full bg-stone-50" />}
              {p && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.logo} alt="" className="relative h-5 w-5 rounded-[5px]" />
              )}
              <span className="relative">{p?.name ?? 'All'}</span>
            </button>
          ))}
        </div>
      )}

      <motion.ul ref={scroller} layoutScroll className="swipe-row relative -mx-6 flex snap-x snap-mandatory gap-3 overflow-x-auto overflow-y-hidden scroll-px-6 px-6 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {/* Keyed by set: a new set replaces the row, only an added card animates out. */}
        <AnimatePresence key={current} mode="popLayout">
        {items.map((w, i) => (
          <motion.li
            key={w.external_id}
            layout={leaveOnAdd ? 'position' : false}
            exit={leaveOnAdd ? { opacity: 0, y: -24, scale: 0.9, transition: { duration: 0.3, ease: EASE } } : undefined}
            initial={still ? false : { opacity: 0, y: 10 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '0px 0px -40px 0px' }}
            transition={{ duration: 0.4, delay: Math.min(i, 6) * 0.045, ease: EASE, layout: { duration: 0.35, ease: EASE } }}
            className={`relative shrink-0 snap-start ${CARD_W[variant]}`}
          >
            <WorkTile work={w} variant={variant} rank={i + 1} dated={dated} groups={groups} onOpen={() => setOpen(w)} onAdd={(g) => add(w, g)} />
          </motion.li>
        ))}
        </AnimatePresence>
      </motion.ul>

      <TitleSheet work={open} onClose={() => setOpen(null)} groups={groups} onAdd={add} inCinemas={inCinemas} />
    </section>
  );
}
