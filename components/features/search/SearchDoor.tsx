'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';

/** The way in from Home. Looks like the field it opens. */
export function SearchDoor() {
  return (
    <Link
      href="/search"
      className="flex h-12 items-center gap-3 rounded-[var(--radius-md)] border border-stone-800 bg-stone-900 px-4 text-[15px] text-stone-400 transition-colors hover:border-stone-600 hover:text-stone-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-50/70"
    >
      <Search className="h-4 w-4 shrink-0" aria-hidden />
      <span className="truncate">Search films, series, games, books, people</span>
      <kbd className="ml-auto hidden rounded border border-stone-700 px-1.5 py-0.5 font-sans text-xs text-stone-400 [@media(hover:hover)]:sm:block">/</kbd>
    </Link>
  );
}

/** "/" or Cmd+K, from any page. */
export function SearchKey() {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable="true"]');
      const slash = e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey;
      const k = e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey);
      // A sheet on top keeps its keys.
      if (e.defaultPrevented || !(slash || k) || document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      const field = document.getElementById('global-search');
      if (field) field.focus();
      else router.push('/search');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);
  return null;
}
