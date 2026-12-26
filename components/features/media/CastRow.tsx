import { PeekLink } from '@/components/ui/peek-link';
import type { ItemStory } from '@/types';

/** The billed cast as faces; each opens the person's page. */
export function CastRow({ cast }: { cast: NonNullable<ItemStory['cast']> }) {
  return (
    <section className="mt-5">
      <h3 className="label-quiet">Cast</h3>
      <ul className="-mx-1 mt-2 flex gap-3 overflow-x-auto overflow-y-hidden px-1 pb-1 [scrollbar-width:none]">
        {cast.map((person) => (
          <li key={person.id} className="w-[4.5rem] shrink-0">
            <PeekLink href={`/people/${person.id}`} peek={{ title: person.name, image: person.photo }} className="group block text-center">
              <span className="mx-auto block h-16 w-16 overflow-hidden rounded-full border border-stone-800 bg-stone-800">
                {person.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={person.photo} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                ) : (
                  <span className="grid h-full w-full place-items-center text-sm text-stone-400">
                    {person.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}
                  </span>
                )}
              </span>
              <span className="mt-1.5 block text-[12px] leading-tight text-stone-200 line-clamp-2">{person.name}</span>
              {person.character && <span className="block text-[11px] leading-tight text-stone-500 line-clamp-1">{person.character}</span>}
            </PeekLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
