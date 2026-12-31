import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { Accessibility, Clapperboard, Clock, ExternalLink, Navigation, Phone, Sparkles, Ticket, MonitorPlay } from 'lucide-react';
import { cinemaById, cinemasNear, cinemaSoon, directionsUrl, programmeFacts, showtimes, type Cinema, type Film } from '@/lib/cinemas';
import { mainCinemas, withSavedIds } from '@/lib/cinemaRank';
import { cinemaPhotos, type CinemaPicture } from '@/lib/cinemaPhotos';
import { onScreen } from '@/lib/home';
import { CinemaCard } from '@/components/features/cinemas/CinemaCard';
import { BackToCinemas, CinemaTop, FactsSkeleton, ShowtimesSkeleton, staticMap } from '@/components/features/cinemas/CinemaTop';
import { RailSkeleton } from '@/components/features/home/RailSkeleton';
import { Showtimes } from '@/components/features/cinemas/Showtimes';
import { FavouriteCinemaButton } from '@/components/features/cinemas/FavouriteCinemaButton';
import { Rail, type RailGroup } from '@/components/features/home/Rail';
import { Button } from '@/components/ui/button';
import { favouriteCinemas } from '@/lib/favouriteCinemas';
import { createClient, getUser } from '@/lib/supabase/server';
import { mayLook } from '@/lib/mayLook';
import { SlowDown } from '@/components/layout/SlowDown';

/** OSM is user-edited: only ever link out to plain web addresses. */
const safeUrl = (u: string | null) => {
  if (!u) return null;
  const withScheme = /^https?:\/\//i.test(u) ? u : `https://${u}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
};

const ACCESS: Record<string, string> = { yes: 'Accessible', designated: 'Accessible', limited: 'Partly accessible', no: 'Not accessible' };

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  // Runs beside the layout's redirect, so it checks for itself.
  const cinema = (await mayLook()) ? await cinemaSoon((await params).id) : null;
  return { title: cinema?.name ?? 'Cinema' };
}

// Every part below waits only for its own data and appears on its own.

async function Top({ full, photos }: { full: Promise<Cinema>; photos: Promise<CinemaPicture[]> }) {
  return <CinemaTop cinema={await full} photos={await photos} />;
}

function Links({ cinema }: { cinema: Cinema }) {
  const website = safeUrl(cinema.website);
  return (
    <>
      {website && (
        <Button asChild>
          <a href={website} target="_blank" rel="noopener noreferrer">
            <Ticket /> Showtimes &amp; tickets
          </a>
        </Button>
      )}
      <Button asChild variant="secondary">
        <a href={directionsUrl(cinema)} target="_blank" rel="noopener noreferrer">
          <Navigation /> Directions
        </a>
      </Button>
      {cinema.phone && (
        <Button asChild variant="outline">
          <a href={`tel:${cinema.phone.replace(/[^\d+]/g, '')}`}>
            <Phone /> Call
          </a>
        </Button>
      )}
    </>
  );
}

const FullLinks = async ({ full }: { full: Promise<Cinema> }) => <Links cinema={await full} />;

async function Facts({ full, programme, now }: { full: Promise<Cinema>; programme: Promise<Film[]>; now: string }) {
  const [cinema, films] = await Promise.all([full, programme]);
  const { next, shows, screens: seen, formats } = programmeFacts(films, now);
  const screens = cinema.screens ?? (seen || null);
  const access = ACCESS[cinema.wheelchair ?? ''];
  const nextDay = next?.start.slice(0, 10) === now.slice(0, 10) ? 'Today' : next?.start.slice(8, 10) + '/' + next?.start.slice(5, 7);
  const facts = [
    next && { icon: Clock, label: 'Next show', value: `${nextDay} ${next.start.slice(11, 16)}`, note: next.title },
    shows > 0 && { icon: Clapperboard, label: 'On the programme', value: `${shows} shows` },
    screens && { icon: MonitorPlay, label: 'Screens', value: String(screens) },
    formats.length > 0 && { icon: Sparkles, label: 'Formats', value: formats.join(', ') },
    access && { icon: Accessibility, label: 'Wheelchair', value: access },
  ].filter((f) => !!f);
  if (facts.length === 0) return null;
  return (
    <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
      {facts.map(({ icon: Icon, label, value, note }) => (
        <div key={label} className="min-w-0 rounded-[var(--radius-md)] border border-stone-800 p-3">
          <dt className="flex items-center gap-1 text-xs text-stone-400"><Icon className="h-3 w-3" /> {label}</dt>
          <dd className="text-stone-100">
            {value}
            {note && <span className="block truncate text-xs text-stone-400">{note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

async function OnHere({ programme, groups, userId }: { programme: Promise<Film[]>; groups: RailGroup[]; userId: string }) {
  return (
    <Rail
      title="On at this cinema"
      subtitle="Tap a film for its story, ratings and trailer"
      works={await onScreen(await programme)}
      groups={groups}
      userId={userId}
      variant="feature"
      inCinemas
    />
  );
}

async function Programme({ full, programme, now }: { full: Promise<Cinema>; programme: Promise<Film[]>; now: string }) {
  const films = await programme;
  if (films.length > 0) {
    return (
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-stone-100">Showtimes</h2>
        <Showtimes films={films} now={now} />
      </section>
    );
  }
  const cinema = await full;
  return (
    <section className="rounded-[var(--radius-md)] border border-dashed border-stone-700 p-4 space-y-1">
      <h2 className="font-medium text-stone-100">Showtimes</h2>
      <p className="text-sm text-stone-400">
        {cinema.webticId
          ? 'No shows listed right now.'
          : 'We can’t read this cinema’s programme yet.'}
        {safeUrl(cinema.website) ? ' Showtimes & tickets opens the cinema’s own page.' : ''}
      </p>
    </section>
  );
}

/** The map has its own place only when photos took the top. */
async function WhereItIs({ photos, cinema }: { photos: Promise<CinemaPicture[]>; cinema: Cinema }) {
  const map = staticMap(cinema);
  if (!map || (await photos).length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-stone-100">Where it is</h2>
      <a href={directionsUrl(cinema)} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${cinema.name}`} className="block overflow-hidden rounded-[var(--radius-md)] border border-stone-800 transition-colors hover:border-stone-600">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={map} alt={`Map of ${cinema.name}`} loading="lazy" className="w-full" />
      </a>
    </section>
  );
}

async function Nearby({ around, cinema, favourites }: { around: Promise<Cinema[]>; cinema: Cinema; favourites: Cinema[] }) {
  const mine = new Set(favourites.map((f) => f.id));
  const nearby = mainCinemas(withSavedIds((await around).filter((c) => c.lat !== cinema.lat || c.lon !== cinema.lon), favourites)).slice(0, 8);
  if (nearby.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-stone-100">Other cinemas nearby</h2>
      <ul className="-mx-6 flex snap-x snap-mandatory gap-3 swipe-row overflow-x-auto overflow-y-hidden scroll-px-6 px-6 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {nearby.map((c) => (
          <li key={c.id} className="w-64 shrink-0 snap-start">
            <CinemaCard cinema={c} favourite={mine.has(c.id)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Sources({ full, programme }: { full: Promise<Cinema>; programme: Promise<Film[]> }) {
  const [cinema, films] = await Promise.all([full, programme]);
  const website = safeUrl(cinema.website);
  return (
    <p className="text-xs text-stone-500">
      Data © Mapbox, © OpenStreetMap contributors{cinema.wikidata ? ', Wikidata' : ''}{cinema.webticId ? ', WebTic' : ''}{films.length > 0 ? ', TMDB' : ''}.
      {website && (
        <>
          {' '}
          <a href={website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-2">
            Official site <ExternalLink className="h-3 w-3" />
          </a>
        </>
      )}
    </p>
  );
}

export default async function CinemaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getUser();
  // The layout redirects signed-out visitors; pages render alongside it.
  if (!user) return null;
  if (!(await mayLook())) return <SlowDown />;

  const supabase = await createClient();
  // Only what the first look needs. The rest is started here and awaited where it is shown.
  const [found, favourites, { data: memberships }] = await Promise.all([
    cinemaSoon(id),
    favouriteCinemas(supabase),
    supabase.from('group_members').select('groups (id, name)').eq('user_id', user.id),
  ]);
  if (!found) notFound();

  const saved = (c: Cinema) => withSavedIds([c], favourites)[0];
  const cinema = saved(found);
  const full = cinemaById(id).then((c) => saved(c ?? found));
  // The same area search that found this cinema: no new call.
  const around = cinemasNear(found.lat, found.lon);
  const programme = found.webticId
    ? showtimes(found.webticId)
    : full.then((c) => (c.webticId ? showtimes(c.webticId) : []));
  const photos = Promise.all([full, around]).then(([c, near]) => cinemaPhotos(c, near));
  const now = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Rome' }).replace(' ', 'T');
  const groups = (memberships ?? [])
    .map((m) => m.groups as unknown as { id: string; name: string } | null)
    .filter((g): g is { id: string; name: string } => !!g);
  const onWebtic = !!found.webticId;

  return (
    <article className="mx-auto max-w-3xl space-y-6">
      <BackToCinemas />

      <Suspense fallback={<CinemaTop cinema={cinema} />}>
        <Top full={full} photos={photos} />
      </Suspense>

      <div className="flex flex-wrap gap-2">
        <FavouriteCinemaButton cinema={cinema} initial={favourites.some((f) => f.id === cinema.id)} />
        <Suspense fallback={<Links cinema={cinema} />}>
          <FullLinks full={full} />
        </Suspense>
      </div>

      {/* The programme's facts first; screens and access join them when OpenStreetMap answers. */}
      <Suspense
        fallback={
          onWebtic ? (
            <Suspense fallback={<FactsSkeleton />}>
              <Facts full={Promise.resolve(cinema)} programme={programme} now={now} />
            </Suspense>
          ) : null
        }
      >
        <Facts full={full} programme={programme} now={now} />
      </Suspense>

      <Suspense fallback={onWebtic ? <RailSkeleton variant="feature" /> : null}>
        <OnHere programme={programme} groups={groups} userId={user.id} />
      </Suspense>

      <Suspense fallback={onWebtic ? <ShowtimesSkeleton /> : null}>
        <Programme full={full} programme={programme} now={now} />
      </Suspense>

      <Suspense fallback={null}>
        <WhereItIs photos={photos} cinema={cinema} />
      </Suspense>

      <Suspense fallback={null}>
        <Nearby around={around} cinema={found} favourites={favourites} />
      </Suspense>

      <Suspense fallback={null}>
        <Sources full={full} programme={programme} />
      </Suspense>
    </article>
  );
}
