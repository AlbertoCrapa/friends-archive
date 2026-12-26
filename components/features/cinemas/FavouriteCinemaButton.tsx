'use client';

import { useEffect, useState, useTransition } from 'react';
import { Heart } from 'lucide-react';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { isOffline, saveChoice, waitingChoice } from '@/lib/offline';
import type { Cinema } from '@/lib/cinemas';

interface Props {
  cinema: Cinema;
  initial: boolean;
  /** Just the heart, for lists. */
  compact?: boolean;
  onSaved?: (favourite: boolean) => void;
}

/** Make this one of your cinemas: it leads the lists and every film's showtimes. Optimistic. */
export function FavouriteCinemaButton({ cinema, initial, compact, onSaved }: Props) {
  const [on, setOn] = useState(initial);
  const [pending, start] = useTransition();
  const { toast } = useToast();
  // Lists learn which cinemas are yours after they have drawn.
  useEffect(() => {
    setOn(initial);
    void waitingChoice('cinema', cinema.id).then((waiting) => waiting !== null && setOn(waiting));
  }, [initial, cinema.id]);

  function toggle() {
    const next = !on;
    setOn(next);
    start(async () => {
      const { id, name, address, image, webticId } = cinema;
      const error = await saveChoice({ kind: 'cinema', id, on: next, cinema: { id, name, address, image, webticId } });
      if (error) {
        setOn(!next);
        toast({ message: error, tone: 'destructive' });
        return;
      }
      onSaved?.(next);
      toast({
        message: next
          ? `${cinema.name} is one of your cinemas. ${isOffline() ? 'It syncs when you are back online.' : 'Films on there show it first.'}`
          : `${cinema.name} is no longer one of your cinemas.`,
      });
    });
  }

  return (
    <Button
      variant={compact ? 'ghost' : 'secondary'}
      size={compact ? 'icon' : 'default'}
      className={compact ? 'h-11 w-11 shrink-0' : undefined}
      onClick={toggle}
      disabled={pending}
      aria-pressed={on}
      aria-label={compact ? `Favourite ${cinema.name}` : undefined}
      title={on ? 'Remove from favourites' : 'Add to favourites'}
    >
      <motion.span key={String(on)} initial={{ scale: 0.6 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}>
        <Heart className={on ? 'fill-rose-500 text-rose-500' : ''} />
      </motion.span>
      {!compact && (on ? 'Remove from favourites' : 'Add to favourites')}
    </Button>
  );
}
