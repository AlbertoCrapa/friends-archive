import Link from 'next/link';
import { PeekLink } from '@/components/ui/peek-link';
import { Heart, Star } from 'lucide-react';
import { CinemaPhoto } from '@/components/features/cinemas/CinemaPhoto';
import { FavouriteCinemaButton } from '@/components/features/cinemas/FavouriteCinemaButton';
import { safeImageUrl } from '@/lib/utils';
import type { Cinema } from '@/lib/cinemas';
import type { ProfileStats, StatTitle, TasteTwin } from '@/lib/profileStats';
import type { MediaType } from '@/types';

const TYPES: Array<{ type: MediaType; one: string; many: string; color: string }> = [
  { type: 'movie', one: 'film', many: 'films', color: '#4fadff' },
  { type: 'tv_series', one: 'series', many: 'series', color: '#a78bfa' },
  { type: 'book', one: 'book', many: 'books', color: '#fbbf24' },
  { type: 'video_game', one: 'game', many: 'games', color: '#34d399' },
];
const SCROLLER = 'swipe-row -mx-6 flex scroll-px-6 gap-3 overflow-x-auto overflow-y-hidden px-6 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';
const CARD = 'rounded-[var(--radius-lg,14px)] border border-white/[0.07] bg-stone-900/60';
const monthName = (key: string, month: 'short' | 'long') =>
  new Date(`${key}-15T12:00:00Z`).toLocaleDateString('en-GB', { month, timeZone: 'UTC' });

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-stone-50">{title}</h2>
        {subtitle && <p className="text-[13px] text-stone-400">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

function Covers({ items }: { items: StatTitle[] }) {
  return (
    <ul className={SCROLLER}>
      {items.map((item) => {
        const cover = safeImageUrl(item.image_url);
        return (
          <li key={item.id} className="w-24 shrink-0">
            <Link href={`/groups/${item.group_id}?item=${item.id}`} className="group block space-y-1.5">
              <span className="grid aspect-[2/3] place-items-center overflow-hidden rounded-[10px] border border-white/10 bg-stone-800 p-2 text-center text-xs text-stone-300">
                {cover ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={cover} alt="" loading="lazy" className="-m-2 h-[calc(100%+1rem)] w-[calc(100%+1rem)] max-w-none object-cover" />
                ) : (
                  <span aria-hidden className="line-clamp-4">{item.title}</span>
                )}
              </span>
              <span className="line-clamp-2 text-xs text-stone-300 group-hover:text-stone-50">{item.title}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

interface Props {
  isOwnProfile: boolean;
  nickname: string;
  stats: ProfileStats;
  /** These three are private: only ever filled on your own profile. */
  cinemas: Cinema[];
  following: Array<{ person_id: number; name: string; photo: string | null }>;
  twin: TasteTwin | null;
}

export function ProfileInsights({ isOwnProfile, nickname, stats, cinemas, following, twin }: Props) {
  const busiest = stats.months.reduce((a, b) => (b.count > a.count ? b : a));
  const year = stats.months.reduce((sum, m) => sum + m.count, 0);

  return (
    <>
      {isOwnProfile && (
        <Section title="Your cinemas" subtitle="Only you can see these. Films on there show them first.">
          {cinemas.length === 0 ? (
            <Link
              href="/cinemas"
              className="flex items-center gap-3 rounded-[var(--radius-md)] border border-dashed border-stone-700 p-4 text-sm text-stone-300 hover:border-stone-500"
            >
              <Heart className="h-4 w-4 shrink-0 text-rose-500" /> Find a cinema and tap its heart to keep it here
            </Link>
          ) : (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {cinemas.map((c) => (
                <li key={c.id} className={`${CARD} flex items-center pr-1 transition-colors hover:border-white/15 hover:bg-stone-900`}>
                  <Link href={`/cinemas/${c.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-2.5 pr-1">
                    <CinemaPhoto cinema={c} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-stone-100">{c.name}</span>
                      {c.address && <span className="block truncate text-xs text-stone-400">{c.address}</span>}
                    </span>
                    {c.webticId && <span className="shrink-0 rounded-full bg-[#4fadff]/15 px-1.5 py-px text-[11px] font-medium text-[#8ccaff]">Showtimes</span>}
                  </Link>
                  <FavouriteCinemaButton compact cinema={c} initial />
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {stats.inProgress.length > 0 && (
        <Section title="In progress">
          <Covers items={stats.inProgress} />
        </Section>
      )}

      {stats.total > 0 && (
        <Section
          title="Finished"
          subtitle={year > 0 ? `${year} in the last 12 months.${busiest.count > 1 ? ` Busiest: ${monthName(busiest.key, 'long')}, with ${busiest.count}.` : ''}` : undefined}
        >
          <div className={`${CARD} space-y-5 p-4`}>
            <div className="space-y-2.5">
              <div aria-hidden className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
                {TYPES.filter((t) => stats.byType[t.type] > 0).map((t) => (
                  <span key={t.type} className="min-w-1" style={{ flexGrow: stats.byType[t.type], backgroundColor: t.color }} />
                ))}
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-stone-300">
                {TYPES.filter((t) => stats.byType[t.type] > 0).map((t) => (
                  <li key={t.type} className="inline-flex items-center gap-1.5">
                    <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: t.color }} />
                    <span className="font-semibold tabular-nums text-stone-50">{stats.byType[t.type]}</span>
                    {stats.byType[t.type] === 1 ? t.one : t.many}
                  </li>
                ))}
              </ul>
            </div>
            {busiest.count > 0 && (
              <ul aria-label="Finished per month" className="flex items-end gap-1.5">
                {stats.months.map((m) => (
                  <li key={m.key} className="flex min-w-0 flex-1 flex-col items-center gap-1 text-[11px] text-stone-400">
                    <span className="sr-only">{monthName(m.key, 'long')}: {m.count}</span>
                    <span aria-hidden className="tabular-nums">{m.count || ''}</span>
                    <span aria-hidden className="w-full rounded-sm bg-[#4fadff]" style={{ height: `${Math.max(2, (m.count / busiest.count) * 64)}px`, opacity: m.count ? 1 : 0.25 }} />
                    <span aria-hidden>{monthName(m.key, 'short').slice(0, 1)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Section>
      )}

      {stats.topShelf.length > 0 && (
        <Section
          title="Top shelf"
          subtitle={`Rated five stars. ${isOwnProfile ? 'Your' : 'Their'} average is ${stats.average!.toFixed(1)} over ${stats.ratedCount} rating${stats.ratedCount === 1 ? '' : 's'}.`}
        >
          <Covers items={stats.topShelf} />
        </Section>
      )}

      {twin && (
        <Link href={`/profile/${encodeURIComponent(twin.nickname)}`} className={`${CARD} flex items-center gap-4 p-4 transition-colors hover:border-white/15 hover:bg-stone-900`}>
          <span className="text-3xl font-semibold tabular-nums tracking-tight text-[#4fadff]">{twin.match}%</span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-stone-50">{twin.nickname} is your taste twin</span>
            <span className="block text-[13px] text-stone-400">Closest stars to yours, over {twin.shared} titles you both rated.</span>
          </span>
        </Link>
      )}

      {(stats.genres.length > 0 || stats.people.length > 0) && (
        <Section title={isOwnProfile ? 'Your taste' : `${nickname}’s taste`} subtitle="Counted over everything finished">
          <ul className="flex flex-wrap gap-2">
            {[...stats.genres.map((g) => ({ ...g, url: undefined as string | undefined })), ...stats.people].map((t, i) => {
              const chip = (
                <>
                  {i >= stats.genres.length && <Star className="h-3 w-3 text-[#4fadff]" />}
                  {t.name} <span className="tabular-nums text-stone-400">{t.count}</span>
                </>
              );
              const cls = 'inline-flex min-h-9 items-center gap-1.5 rounded-full border border-stone-700 px-3 text-[13px] text-stone-200';
              return (
                <li key={`${i}-${t.name}`}>
                  {t.url?.startsWith('/people/') ? <PeekLink href={t.url} peek={{ title: t.name }} className={`${cls} hover:border-stone-500`}>{chip}</PeekLink> : <span className={cls}>{chip}</span>}
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {following.length > 0 && (
        <Section title="People you follow" subtitle="Only you can see these">
          <ul className={SCROLLER}>
            {following.map((p) => (
              <li key={p.person_id} className="w-20 shrink-0">
                <PeekLink href={`/people/${p.person_id}`} peek={{ title: p.name, image: p.photo }} className="group block space-y-1.5 text-center">
                  <span className="mx-auto grid h-16 w-16 place-items-center overflow-hidden rounded-full border border-white/10 bg-stone-800 text-lg text-stone-300">
                    {p.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.photo} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      p.name[0]
                    )}
                  </span>
                  <span className="line-clamp-2 text-xs text-stone-300 group-hover:text-stone-50">{p.name}</span>
                </PeekLink>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
