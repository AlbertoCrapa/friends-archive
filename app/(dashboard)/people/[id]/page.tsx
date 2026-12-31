import { Suspense } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient, getUser } from '@/lib/supabase/server';
import { getPerson, type Person } from '@/lib/people';
import { mayLook } from '@/lib/mayLook';
import { SlowDown } from '@/components/layout/SlowDown';
import { PersonWorks } from '@/components/features/people/PersonWorks';
import { Rail } from '@/components/features/home/Rail';
import { BackButton } from '@/components/ui/back-button';
import { FollowButton } from '@/components/features/people/FollowButton';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  // Runs beside the layout's redirect, so it checks for itself.
  const person = (await mayLook()) ? await getPerson(Number((await params).id)) : null;
  return { title: person?.name ?? 'Person' };
}

const age = (born: string, died: string | null) => {
  const end = died ? new Date(died) : new Date();
  const b = new Date(born);
  return end.getFullYear() - b.getFullYear() - (end < new Date(end.getFullYear(), b.getMonth(), b.getDate()) ? 1 : 0);
};

type Db = Awaited<ReturnType<typeof createClient>>;

/** Their work that is already in your groups. */
async function InYourGroups({ supabase, person, groups }: { supabase: Db; person: Person; groups: { id: string; name: string }[] }) {
  const ids = [...new Set([...person.acting, ...person.crew].map((c) => c.external_id))].slice(0, 300);
  if (groups.length === 0 || ids.length === 0) return null;
  const { data: owned } = await supabase
    .from('media_items')
    .select('id, title, group_id, external_id')
    .in('group_id', groups.map((g) => g.id))
    .in('external_id', ids);
  if (!owned?.length) return null;
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold tracking-tight text-stone-100">In your groups</h2>
      <ul className="flex flex-wrap gap-2">
        {owned.map((o) => (
          <li key={o.id}>
            <Link
              href={`/groups/${o.group_id}?item=${o.id}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-stone-700 px-3.5 text-sm text-stone-200 hover:border-stone-500"
            >
              {o.title} <span className="text-stone-500">· {groupName.get(o.group_id)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const user = await getUser();
  // The layout redirects signed-out visitors; pages render alongside it.
  if (!user) return null;
  if (!(await mayLook())) return <SlowDown />;
  const supabase = await createClient();
  const [person, { data: memberships }, { data: fav }] = await Promise.all([
    getPerson(id),
    supabase.from('group_members').select('groups (id, name)').eq('user_id', user.id),
    // Errors (table not created yet) read as "not following".
    supabase.from('favourite_people').select('person_id').eq('user_id', user.id).eq('person_id', id).maybeSingle(),
  ]);
  if (!person) notFound();
  const groups = (memberships ?? [])
    .map((m) => m.groups as unknown as { id: string; name: string } | null)
    .filter((g): g is { id: string; name: string } => !!g);

  return (
    <article className="space-y-10">
      {/* Hero: their best-known film's still, washed into the page. */}
      <header className="relative -mx-6 -mt-8 overflow-hidden">
        {person.knownFor.find((c) => c.backdrop)?.backdrop && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={person.knownFor.find((c) => c.backdrop)!.backdrop!}
            alt=""
            className="absolute inset-0 h-full w-full scale-105 object-cover opacity-40 blur-[2px]"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b0b0f] via-[#0b0b0f]/70 to-[#0b0b0f]/20" />
        <BackButton className="absolute left-6 top-4 z-10" />
        <div className="relative flex items-end gap-5 px-6 pb-6 pt-28 sm:pt-40">
          {person.photo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={person.photo}
              alt={person.name}
              // The small one you pressed to get here is on the device already.
              style={{ backgroundImage: `url(${person.photo.replace('/h632/', '/w185/')})`, backgroundSize: 'cover' }}
              className="h-36 w-28 shrink-0 rounded-[var(--radius-lg,14px)] border border-white/10 object-cover shadow-2xl sm:h-52 sm:w-40"
            />
          )}
          <div className="min-w-0 space-y-2 pb-1">
            {person.department && (
              <span className="inline-block rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wider text-stone-200 ring-1 ring-white/15">
                {person.department === 'Acting' ? 'Actor' : person.department}
              </span>
            )}
            <h1 className="text-3xl font-semibold leading-tight tracking-tight text-stone-50 sm:text-5xl">{person.name}</h1>
            <p className="text-sm text-stone-300">
              {[
                person.born &&
                  `Born ${new Date(person.born).toLocaleDateString('en-GB', { year: 'numeric', month: 'long', day: 'numeric' })}` +
                    (person.died ? '' : ` (${age(person.born, null)})`),
                person.died &&
                  `Died ${new Date(person.died).toLocaleDateString('en-GB', { year: 'numeric', month: 'long', day: 'numeric' })}` +
                    (person.born ? ` (${age(person.born, person.died)})` : ''),
                person.birthplace,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <div className="pt-1">
              <FollowButton id={person.id} name={person.name} photo={person.photo} initial={!!fav} />
            </div>
          </div>
        </div>
      </header>

      {person.bio && (
        <details className="group max-w-3xl">
          <summary className="cursor-pointer list-none text-[15px] leading-relaxed text-stone-300">
            <span className="line-clamp-4 group-open:line-clamp-none whitespace-pre-line">{person.bio}</span>
            <span className="mt-1 inline-block text-sm text-stone-500 group-open:hidden">Read more</span>
          </summary>
        </details>
      )}

      <Suspense fallback={null}>
        <InYourGroups supabase={supabase} person={person} groups={groups} />
      </Suspense>

      <Rail title="Known for" works={person.knownFor} variant="wide" groups={groups} userId={user.id} />
      <PersonWorks acting={person.acting} crew={person.crew} groups={groups} userId={user.id} />

      <p className="text-xs text-stone-500">Data from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
    </article>
  );
}
