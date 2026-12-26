import { Suspense } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Accessibility, ArrowLeft, Clapperboard, Clock, ExternalLink, MapPin, Navigation, Phone, Sparkles, Ticket, MonitorPlay } from 'lucide-react';
import { cinemaById, cinemasNear, directionsUrl, programmeFacts, showtimes } from '@/lib/cinemas';
import { mainCinemas, withSavedIds } from '@/lib/cinemaRank';
import { cinemaPhotos, type CinemaPicture } from '@/lib/cinemaPhotos';
import { onScreen } from '@/lib/home';
import { CinemaCard } from '@/components/features/cinemas/CinemaCard';
import { CinemaGallery } from '@/components/features/cinemas/CinemaGallery';
import { CinemaPhoto } from '@/components/features/cinemas/CinemaPhoto';
import { Showtimes } from '@/components/features/cinemas/Showtimes';
import { FavouriteCinemaButton } from '@/components/features/cinemas/FavouriteCinemaButton';
import { Rail } from '@/components/features/home/Rail';
import { Button } from '@/components/ui/button';
import { favouriteCinemas } from '@/lib/favouriteCinemas';
import { createClient, getUser } from '@/lib/supabase/server';

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;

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

const staticMap = (lat: number, lon: number, w: number, h: number) =>
  TOKEN
    ? `https://api.mapbox.com/styles/v1/mapbox/dark-v11/static/pin-l+4fadff(${lon},${lat})/${lon},${lat},15,0/${w}x${h}@2x?access_token=${TOKEN}`
    : null;

const ACCESS: Record<string, string> = { yes: 'Accessible', designated: 'Accessible', limited: 'Partly accessible', no: 'Not accessible' };

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const cinema = await cinemaById((await params).id);
  return { title: cinema?.name ?? 'Cinema' };
}

async function Photos({ photos, ...rest }: { photos: Promise<CinemaPicture[]>; name: string; map: string | null; children: React.ReactNode }) {
  return <CinemaGallery {...rest} photos={await photos} />;
}

/** The map has its own place only when photos took the top. */
async function WhereItIs({ photos, name, map, directions }: { photos: Promise<CinemaPicture[]>; name: string; map: string | null; directions: string }) {
  if (!map || (await photos).length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-stone-100">Where it is</h2>
      <a href={directions} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${name}`} className="block overflow-hidden rounded-[var(--radius-md)] border border-stone-800 transition-colors hover:border-stone-600">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={map} alt={`Map of ${name}`} loading="lazy" className="w-full" />
      </a>
    </section>
  );
}

export default async function CinemaPage({ params }: { params: Promise<{ id: string }> }) {
  const found = await cinemaById((await params).id);
  if (!found) notFound();

  const user = await getUser();
  // The layout redirects signed-out visitors; pages render alongside it.
  if (!user) return null;

  const supabase = await createClient();
  const [films, favourites, around, { data: memberships }] = await Promise.all([
    found.webticId ? showtimes(found.webticId) : [],
    favouriteCinemas(supabase),
    // The same area search that found this cinema: already cached, no new call.
    cinemasNear(found.lat, found.lon),
    supabase.from('group_members').select('groups (id, name)').eq('user_id', user.id),
  ]);
  const groups = (memberships ?? [])
    .map((m) => m.groups as unknown as { id: string; name: string } | null)
    .filter((g): g is { id: string; name: string } => !!g);
  const mine = new Set(favourites.map((f) => f.id));
  const [cinema] = withSavedIds([found], favourites);
  const nearby = mainCinemas(withSavedIds(around.filter((c) => c.lat !== found.lat || c.lon !== found.lon), favourites)).slice(0, 8);

  const now = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Rome' }).replace(' ', 'T');
  const programme = programmeFacts(films, now);
  const works = await onScreen(films);
  const website = safeUrl(cinema.website);
  const map = staticMap(cinema.lat, cinema.lon, 640, 280);
  // Not awaited: looking at the cinema's site takes seconds the first time.
  const photos = cinemaPhotos(found, around);
  const place = cinema.address;
  const screens = cinema.screens ?? (programme.screens || null);
  const access = ACCESS[cinema.wheelchair ?? ''];
  const nextDay = programme.next?.start.slice(0, 10) === now.slice(0, 10) ? 'Today' : programme.next?.start.slice(8, 10) + '/' + programme.next?.start.slice(5, 7);
  const facts = [
    programme.next && { icon: Clock, label: 'Next show', value: `${nextDay} ${programme.next.start.slice(11, 16)}`, note: programme.next.title },
    programme.shows > 0 && { icon: Clapperboard, label: 'On the programme', value: `${programme.shows} shows` },
    screens && { icon: MonitorPlay, label: 'Screens', value: String(screens) },
    programme.formats.length > 0 && { icon: Sparkles, label: 'Formats', value: programme.formats.join(', ') },
    access && { icon: Accessibility, label: 'Wheelchair', value: access },
  ].filter((f) => !!f);

  const title = (
    <div className="flex items-end gap-3">
      <CinemaPhoto cinema={{ ...cinema, image: null }} />
      <div className="min-w-0">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-stone-50">{cinema.name}</h1>
        {place && (
          <p className="mt-1 flex items-start gap-1.5 text-sm text-stone-300">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {place}
          </p>
        )}
      </div>
    </div>
  );

  return (
    <article className="mx-auto max-w-3xl space-y-6">
      <Link href="/cinemas" className="inline-flex items-center gap-1.5 text-sm text-stone-400 hover:text-stone-100">
        <ArrowLeft className="h-4 w-4" /> Cinemas
      </Link>

      <Suspense fallback={<CinemaGallery name={cinema.name} photos={[]} map={map}>{title}</CinemaGallery>}>
        <Photos photos={photos} name={cinema.name} map={map}>{title}</Photos>
      </Suspense>

      <div className="flex flex-wrap gap-2">
        <FavouriteCinemaButton cinema={cinema} initial={mine.has(cinema.id)} />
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
      </div>

      {facts.length > 0 && (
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
      )}

      <Rail
        title="On at this cinema"
        subtitle="Tap a film for its story, ratings and trailer"
        works={works}
        groups={groups}
        userId={user.id}
        variant="feature"
        inCinemas
      />

      {films.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-stone-100">Showtimes</h2>
          <Showtimes films={films} now={now} />
        </section>
      ) : (
        <section className="rounded-[var(--radius-md)] border border-dashed border-stone-700 p-4 space-y-1">
          <h2 className="font-medium text-stone-100">Showtimes</h2>
          <p className="text-sm text-stone-400">
            {cinema.webticId
              ? 'No shows listed right now.'
              : 'We can’t read this cinema’s programme yet.'}
            {website ? ' Showtimes & tickets opens the cinema’s own page.' : ''}
          </p>
        </section>
      )}

      <Suspense fallback={null}>
        <WhereItIs photos={photos} name={cinema.name} map={map} directions={directionsUrl(cinema)} />
      </Suspense>

      {nearby.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-stone-100">Other cinemas nearby</h2>
          <ul className="-mx-6 flex snap-x snap-mandatory gap-3 overflow-x-auto overflow-y-hidden scroll-px-6 px-6 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {nearby.map((c) => (
              <li key={c.id} className="w-64 shrink-0 snap-start">
                <CinemaCard cinema={c} favourite={mine.has(c.id)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-stone-500">
        Data © Mapbox, © OpenStreetMap contributors{cinema.wikidata ? ', Wikidata' : ''}{cinema.webticId ? ', WebTic' : ''}{works.length > 0 ? ', TMDB' : ''}.
        {website && (
          <>
            {' '}
            <a href={website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-2">
              Official site <ExternalLink className="h-3 w-3" />
            </a>
          </>
        )}
      </p>
    </article>
  );
}
