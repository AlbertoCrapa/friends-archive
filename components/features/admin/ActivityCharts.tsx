'use client';

import { Bar, BarChart, XAxis } from 'recharts';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import type { AdminOverview } from '@/lib/adminOverview';

// Three measures on three scales: three small charts, one hue, never one plot.
const MEASURES = [
  { key: 'titles', label: 'Titles added' },
  { key: 'comments', label: 'Comments' },
  { key: 'members', label: 'New members' },
] as const;

export function ActivityCharts({ days }: { days: AdminOverview['days'] }) {
  const data = days.map((d) => ({ ...d, label: new Date(`${d.day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) }));
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {MEASURES.map(({ key, label }) => {
        const total = days.reduce((n, d) => n + d[key], 0);
        const config: ChartConfig = { [key]: { label, color: 'var(--chart-volume)' } };
        return (
          <section key={key} className="rounded-[var(--radius-lg)] border border-white/[0.07] bg-stone-900 p-4">
            <h3 className="text-sm text-stone-300">{label}</h3>
            <p className="text-2xl font-semibold tabular-nums text-stone-50">{total.toLocaleString('en-GB')}</p>
            <ChartContainer config={config} style={{ height: 96 }} className="mt-2">
              <BarChart data={data} margin={{ left: 14, right: 14, top: 4, bottom: 0 }} barCategoryGap={2}>
                <XAxis dataKey="label" tickLine={false} axisLine={false} interval={28} tickMargin={6} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey={key} fill={`var(--color-${key})`} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ChartContainer>
          </section>
        );
      })}
    </div>
  );
}
