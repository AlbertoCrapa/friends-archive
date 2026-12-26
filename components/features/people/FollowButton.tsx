'use client';

import { useEffect, useState, useTransition } from 'react';
import { Heart } from 'lucide-react';
import { motion } from 'framer-motion';
import { useToast } from '@/components/ui/toast';
import { isOffline, saveChoice, waitingChoice } from '@/lib/offline';

/** Follow a person: their new work shows up on Home. Optimistic. */
export function FollowButton({ id, name, photo, initial }: { id: number; name: string; photo: string | null; initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, start] = useTransition();
  const { toast } = useToast();
  // The saved page of an offline visit does not know what was tapped since.
  useEffect(() => void waitingChoice('person', id).then((waiting) => waiting !== null && setOn(waiting)), [id]);

  function toggle() {
    const next = !on;
    setOn(next);
    start(async () => {
      const error = await saveChoice({ kind: 'person', id, on: next, name, photo });
      if (error) {
        setOn(!next);
        toast({ message: error, tone: 'destructive' });
      } else if (next) toast({ message: `Following ${name}. ${isOffline() ? 'It syncs when you are back online.' : 'Their new work appears on Home.'}` });
    });
  }

  return (
    <button
      onClick={toggle}
      disabled={pending}
      aria-pressed={on}
      className="inline-flex min-h-10 items-center gap-2 rounded-full border border-white/20 bg-black/30 px-4 text-sm font-medium text-stone-100 backdrop-blur transition-colors hover:border-white/40 aria-pressed:border-transparent aria-pressed:bg-stone-50 aria-pressed:text-stone-900"
    >
      <motion.span key={String(on)} initial={{ scale: 0.6 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}>
        <Heart className={`h-4 w-4 ${on ? 'fill-rose-500 text-rose-500' : ''}`} />
      </motion.span>
      {on ? 'Following' : 'Follow'}
    </button>
  );
}
