'use client';

import { useActionState, useState, useTransition } from 'react';
import { CircleCheck, TriangleAlert, X } from 'lucide-react';
import { allowEmail, announce, checkServices, disallowEmail, type ActionResult, type HealthCheck } from '@/app/actions/admin';
import { Button } from '@/components/ui/button';
import { FormBanner } from '@/components/ui/form-banner';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const START: ActionResult = { error: null };

function Result({ state }: { state: ActionResult }) {
  if (state.error) return <FormBanner message={state.error} />;
  return state.message ? <FormBanner variant="success" message={state.message} /> : null;
}

export function AllowEmailForm() {
  const [state, action, busy] = useActionState(allowEmail, START);
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="allow-email">Email</Label>
          <Input id="allow-email" name="email" type="email" required autoComplete="off" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="allow-note">Who is it (optional)</Label>
          <Input id="allow-note" name="note" maxLength={100} autoComplete="off" />
        </div>
        <Button type="submit" disabled={busy}>{busy ? 'Adding' : 'Allow email'}</Button>
      </div>
      <Result state={state} />
    </form>
  );
}

export function RemoveEmail({ email }: { email: string }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      {error && <span role="alert" className="text-xs text-red-300">{error}</span>}
      <button
        disabled={busy}
        aria-label={`Remove ${email}`}
        onClick={() => start(async () => setError((await disallowEmail(email)).error))}
        className="grid h-11 w-11 place-items-center rounded-full text-stone-400 hover:bg-stone-800 hover:text-stone-50 disabled:opacity-50 sm:h-9 sm:w-9"
      >
        <X className="h-4 w-4" />
      </button>
    </span>
  );
}

export function AnnounceForm({ members }: { members: number | null }) {
  const [state, action, busy] = useActionState(announce, START);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm(`Send this to ${members === null ? 'every member' : `all ${members} members`}? It cannot be taken back.`)) e.preventDefault();
      }}
      className="space-y-3"
    >
      <div className="space-y-1.5">
        <Label htmlFor="ann-title">Title</Label>
        <Input id="ann-title" name="title" required maxLength={80} autoComplete="off" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ann-body">Message (optional)</Label>
        <Textarea id="ann-body" name="body" maxLength={240} rows={3} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ann-href">Page it opens (optional)</Label>
        <Input id="ann-href" name="href" placeholder="/news" autoComplete="off" />
      </div>
      <Button type="submit" disabled={busy}>{busy ? 'Sending' : 'Send to everyone'}</Button>
      <Result state={state} />
    </form>
  );
}

export function ServiceChecks() {
  const [checks, setChecks] = useState<HealthCheck[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, start] = useTransition();
  const run = () =>
    start(async () => {
      setFailed(false);
      try {
        // What is broken goes first: that is what you came for.
        setChecks((await checkServices()).sort((a, b) => Number(a.ok) - Number(b.ok)));
      } catch {
        setFailed(true);
      }
    });
  return (
    <div className="space-y-3">
      <Button onClick={run} disabled={busy} variant="secondary">{busy ? 'Checking' : checks ? 'Check again' : 'Check every service'}</Button>
      {failed && <FormBanner message="The check did not finish. Try again." />}
      {checks && (
        <ul className="divide-y divide-stone-800">
          {checks.map((c) => (
            <li key={c.name} className="flex items-start gap-3 py-2.5 text-sm">
              {c.ok ? <CircleCheck aria-label="Working" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> : <TriangleAlert aria-label="Broken" className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />}
              <span className="min-w-0 flex-1">
                <span className="text-stone-100">{c.name}</span>
                <span className={`block text-[13px] ${c.ok ? 'text-stone-400' : 'text-red-200'}`}>{c.detail}</span>
              </span>
              <span className="tabular-nums text-stone-400">{c.ms} ms</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
