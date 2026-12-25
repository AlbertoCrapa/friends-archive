'use client';

import { useState } from 'react';
import { Moon } from 'lucide-react';
import { GlideSelect } from '@/components/micro/GlideSelect';
import { truncate } from '@/lib/utils';
import { TonightPicks } from './TonightPicks';
import type { TonightItem } from '@/lib/tonight';

export interface TonightGroup {
  id: string;
  name: string;
  members: { id: string; nickname: string }[];
  items: TonightItem[];
}

/** Home: the suggestions are already on the table; the filters only refine them. */
export function TonightWidget({ groups }: { groups: TonightGroup[] }) {
  const [id, setId] = useState(groups[0].id);
  const group = groups.find((g) => g.id === id) ?? groups[0];
  return (
    <section className="space-y-4 rounded-[var(--radius-lg,16px)] border border-white/[0.07] bg-stone-900/50 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-stone-50">
            <Moon className="h-5 w-5 shrink-0 text-amber-300" aria-hidden /> What to watch tonight
          </h2>
          <p className="text-[13px] text-stone-400">Suggestions from your group&rsquo;s list that none of you has seen yet</p>
        </div>
        {groups.length > 1 ? (
          <GlideSelect
            label="Group"
            className="mi-select-touch"
            align="right"
            value={group.id}
            onChange={setId}
            options={groups.map((g) => ({ value: g.id, label: truncate(g.name, 26) }))}
          />
        ) : <span className="truncate text-[13px] text-stone-300">{group.name}</span>}
      </div>
      {/* Keyed: another group means other people, so nothing carries over. */}
      <TonightPicks key={group.id} groupId={group.id} items={group.items} members={group.members} />
    </section>
  );
}
