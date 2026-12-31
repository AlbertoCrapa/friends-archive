'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import { Clapperboard, House, Newspaper, Search, User } from 'lucide-react';

/**
 * Phone-only tab bar: the sections live under the thumb, as in a native app.
 * Wider screens keep the header nav.
 */
export function BottomNav({ nickname }: { nickname: string | null }) {
  const pathname = usePathname();
  const tabs = [
    { href: '/dashboard', label: 'Home', Icon: House, match: ['/dashboard', '/groups'] },
    { href: '/search', label: 'Search', Icon: Search, match: ['/search'] },
    { href: '/news', label: 'News', Icon: Newspaper, match: ['/news'] },
    { href: '/cinemas', label: 'Cinemas', Icon: Clapperboard, match: ['/cinemas'] },
    ...(nickname ? [{ href: `/profile/${nickname}`, label: 'Profile', Icon: User, match: ['/profile'] }] : []),
  ];

  return (
    <nav
      aria-label="Sections"
      className="sm:hidden fixed inset-x-0 bottom-0 z-40 border-t border-stone-800/60 bg-stone-950/[0.97] backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="flex">
        {tabs.map(({ href, label, Icon, match }) => {
          const active = match.some((m) => pathname === m || pathname.startsWith(`${m}/`));
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                // The whole page, ahead of the tap (default is only its spinner).
                // Not Search: it carries every title of your groups.
                prefetch={href !== '/search' || undefined}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-stone-50' : 'text-stone-500'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="bottom-nav-pill"
                    transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute top-1.5 h-7 w-14 rounded-full bg-stone-800"
                  />
                )}
                <Icon className="relative h-5 w-5" strokeWidth={active ? 2.2 : 1.8} />
                <span className="relative">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
