'use client';

import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { peekAt } from '@/lib/peek';

/**
 * For a page reached from many places: back to the one you came from, with its
 * sheet still open. Someone who landed here from a link goes to Home instead of
 * leaving the app.
 */
export function BackButton({ className = '' }: { className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <button
      type="button"
      // A peek is only left by a link inside the app (lib/peek.ts).
      onClick={() => (peekAt(pathname) ? router.back() : router.push('/dashboard'))}
      className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-[13px] text-stone-300 transition-colors hover:text-stone-50 ${className}`}
    >
      <ArrowLeft className="h-4 w-4" /> Back
    </button>
  );
}
