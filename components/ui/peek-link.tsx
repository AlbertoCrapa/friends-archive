'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { leavePeek, type Peek } from '@/lib/peek';

/** A link that tells the next page's loading screen what it already knows (lib/peek.ts). */
export function PeekLink({ peek, href, onClick, ...rest }: Omit<ComponentProps<typeof Link>, 'href'> & { href: string; peek: Peek }) {
  return (
    <Link
      href={href}
      onClick={(event) => {
        leavePeek(href, peek);
        onClick?.(event);
      }}
      {...rest}
    />
  );
}
