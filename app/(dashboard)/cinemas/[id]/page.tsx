import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ExternalLink, MapPin, Navigation, Phone, Ticket, MonitorPlay } from 'lucide-react';
import { cinemaById, directionsUrl, showtimes } from '@/lib/cinemas';
import { Showtimes } from '@/components/features/cinemas/Showtimes';
import { Button } from '@/components/ui/button';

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

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const cinema = await cinemaById((await params).id);
  return { title: cinema?.name ?? 'Cinema' };
}

export default async function CinemaPage({ params }: { params: Promise<{ id: string }> }) {
  const cinema = await cinemaById((await params).id);
  if (!cinema) notFound();

  const films = cinema.webticId ? await showtimes(cinema.webticId) : [];
  const website = safeUrl(cinema.website);
  const map = staticMap(cinema.lat, cinema.lon, 640, 280);
  const hero = cinema.image ?? map;
  const place = cinema.address;

  return (
    <article className="mx-auto max-w-3xl space-y-6">
      <Link href="/cinemas" className="inline-flex items-center gap-1.5 text-sm text-stone-400 hover:text-stone-100">
        <ArrowLeft className="h-4 w-4" /> Cinemas
      </Link>

      <div className="relative overflow-hidden rounded-[var(--radius-lg,14px)] border border-stone-800 bg-gradient-to-b from-stone-900 to-stone-950">
        {hero ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={hero} alt={cinema.image ? cinema.name : `Map of ${cinema.name}`} className="h-56 sm:h-72 w-full object-cover" />
        ) : (
          <div className="h-40" />
        )}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0b0b0f] via-[#0b0b0f]/70 to-transparent p-5 pt-16">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-stone-50">{cinema.name}</h1>
          {place && (
            <p className="mt-1 flex items-center gap-1.5 text-sm text-stone-300">
              <MapPin className="h-3.5 w-3.5" /> {place}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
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

      <dl className="grid grid-cols-2 gap-3 text-sm">
        {cinema.screens && (
          <div className="rounded-[var(--radius-md)] border border-stone-800 p-3">
            <dt className="flex items-center gap-1 text-xs text-stone-500"><MonitorPlay className="h-3 w-3" /> Screens</dt>
            <dd className="text-stone-100">{cinema.screens}</dd>
          </div>
        )}
      </dl>

      {films.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-stone-100">Showtimes</h2>
          <Showtimes films={films} />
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

      {cinema.image && map && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={map} alt={`Map of ${cinema.name}`} className="w-full rounded-[var(--radius-md)] border border-stone-800" />
      )}

      <p className="text-xs text-stone-500">
        Data © Mapbox, © OpenStreetMap contributors{cinema.wikidata ? ', Wikidata, Wikimedia Commons' : ''}{cinema.webticId ? ', WebTic' : ''}.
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
