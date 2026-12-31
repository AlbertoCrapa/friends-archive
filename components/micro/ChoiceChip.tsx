import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** One of several things you can turn on. Off is outlined, on is filled and ticked. */
export function ChoiceChip({ on, onPress, children }: { on: boolean; onPress: () => void; children: string }) {
  return (
    <Button type="button" size="sm" variant={on ? 'secondary' : 'outline'} aria-pressed={on} onClick={onPress} className={`min-h-10 max-w-full shrink-0 gap-1.5 border ${on ? 'border-white/25 text-stone-50' : 'text-stone-300'}`}>
      {on && <Check className="h-3.5 w-3.5" aria-hidden />}
      <span className="truncate">{children}</span>
    </Button>
  );
}
