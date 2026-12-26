'use client';

import { useState } from 'react';
import { PeekLink } from '@/components/ui/peek-link';

/**
 * A credited name. Ours opens inside the app, a provider's page in a new tab,
 * and without a page it is only a name.
 */
export function PersonName({ person, className, plainClassName }: { person: { name: string; url?: string }; className?: string; plainClassName?: string }) {
  // An archive shows a hundred names: get a page ready only for the one you reach for.
  const [near, setNear] = useState(false);
  // A row opens its own sheet when pressed: the name inside it must not.
  const stop = (event: React.MouseEvent) => event.stopPropagation();
  if (!person.url) return plainClassName ? <span className={plainClassName}>{person.name}</span> : person.name;
  if (person.url.startsWith('/')) {
    return (
      <PeekLink
        href={person.url}
        peek={{ title: person.name }}
        prefetch={near ? null : false}
        onPointerEnter={() => setNear(true)}
        onFocus={() => setNear(true)}
        onClick={stop}
        className={className}
      >
        {person.name}
      </PeekLink>
    );
  }
  return <a href={person.url} target="_blank" rel="noopener noreferrer" onClick={stop} className={className}>{person.name}</a>;
}
