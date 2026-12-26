'use client';

// "Import anything": a file in any text shape (or pasted text) is read by
// Gemini chunk by chunk, the rows are checked with the exact import's own
// validator, the member reviews them (warnings first), and what they confirm
// goes to the same background runner as the exact import.

import { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, CircleX, FileUp, Sparkles } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { GlideSelect } from '@/components/micro/GlideSelect';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import { FormBanner } from '@/components/ui/form-banner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { isOffline } from '@/lib/offline';
import { useArchiveImport } from '@/components/features/groups/ArchiveImport';
import { itemKey, MEDIA_TYPES } from '@/lib/groupArchive';
import { chunkLines, prepareLines, reviewRows, type AiRow, type DraftRow } from '@/lib/smartImport';
import type { MediaType } from '@/types';

/** Gemini free tier allows ~15 calls a minute app-wide: one chunk every 4.5 s stays well inside. */
const CHUNK_GAP_MS = 4500;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const EASE = [0.22, 1, 0.36, 1] as const;

const TYPE_LABEL: Record<MediaType, string> = { movie: 'Movie', tv_series: 'Series', book: 'Book', video_game: 'Game' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Phase = { name: 'pick' } | { name: 'reading'; done: number; total: number } | { name: 'review' };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  group: { id: string; name: string };
  userId: string;
}

export function SmartImport({ open, onOpenChange, group, userId }: Props) {
  const archiveImport = useArchiveImport();
  const fileRef = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  const [phase, setPhase] = useState<Phase>({ name: 'pick' });
  const [pasted, setPasted] = useState('');
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [existing, setExisting] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const reviewed = useMemo(() => reviewRows(drafts, existing), [drafts, existing]);
  const ready = reviewed.filter((r) => r.item).length;
  const flagged = reviewed.filter((r) => r.item && r.warnings.length).length;
  const skipped = reviewed.length - ready;

  function reset() {
    cancelled.current = true;
    setPhase({ name: 'pick' });
    setDrafts([]);
    setNotes([]);
    setError(null);
    setPasted('');
  }

  async function read(text: string) {
    setError(null);
    if (isOffline()) return setError('You are offline. The AI reader needs a connection.');
    const { header, lines } = prepareLines(text);
    if (lines.length === 0) return setError('There is nothing to read in this file.');
    const { chunks, used } = chunkLines(lines);
    const found: string[] = [];
    if (used < lines.length) {
      found.push(`Only the first ${used} of ${lines.length} lines were read. Split the file and import the rest separately.`);
    }

    cancelled.current = false;
    setPhase({ name: 'reading', done: 0, total: chunks.length });
    // Load what the group already has while the AI reads.
    const existingQuery = createClient().from('media_items').select('title, type').eq('group_id', group.id);

    const rows: AiRow[] = [];
    let failed = 0;
    for (const [i, chunk] of chunks.entries()) {
      if (cancelled.current) return;
      const started = Date.now();
      const ask = () =>
        fetch('/api/smart-import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ header, lines: chunk }),
        }).catch(() => null);
      let res = await ask();
      // One retry: our own per-minute guard (429) needs a longer wait than a
      // momentary "model overloaded" from Google (502).
      if (res?.status === 429 || res?.status === 502 || !res) {
        await sleep(res?.status === 429 ? 20_000 : 4000);
        res = await ask();
      }
      if (res?.status === 503) {
        setPhase({ name: 'pick' });
        return setError('The AI reader is not set up on this server. Use “Exact import” with an archive file instead.');
      }
      const data = res?.ok ? ((await res.json()) as { rows: AiRow[] }) : null;
      if (data?.rows) rows.push(...data.rows);
      else failed += 1;
      setPhase({ name: 'reading', done: i + 1, total: chunks.length });
      if (i < chunks.length - 1) await sleep(Math.max(0, CHUNK_GAP_MS - (Date.now() - started)));
    }
    if (cancelled.current) return;

    if (failed) found.push(`${failed} of ${chunks.length} parts could not be read (AI busy or down). Import those lines again later.`);
    const { data: have } = await existingQuery;
    setExisting(new Set((have ?? []).map((r) => itemKey(r.title, r.type as MediaType))));
    setDrafts(rows.map((r, id) => ({ ...r, id, included: true })));
    setNotes(found);
    if (rows.length === 0) {
      setPhase({ name: 'pick' });
      return setError(failed ? 'The AI could not read this file right now. Try again in a minute.' : 'No titles were found in this file.');
    }
    setPhase({ name: 'review' });
  }

  async function pickFile(file: File) {
    if (file.size > MAX_TEXT_BYTES) return setError('This file is too large (max 2 MB). Split it in smaller files.');
    const text = await file.text();
    // Binary files (xlsx, pdf…) read as garbage: ask for a text export instead.
    if (/\u0000/.test(text.slice(0, 2000))) {
      return setError('This file is not text. Export it as CSV or copy-paste the list instead.');
    }
    read(text);
  }

  const patch = (id: number, change: Partial<DraftRow>) =>
    setDrafts((list) => list.map((d) => (d.id === id ? { ...d, ...change } : d)));

  function confirm() {
    const items = reviewed.flatMap((r) => (r.item ? [r.item] : []));
    const started = archiveImport.start({ groupId: group.id, groupName: group.name, userId, items, invalid: skipped });
    if (!started) return setError('Another import is still running. Wait for it to finish.');
    reset();
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#4fadff]" /> Import from any list
          </DialogTitle>
          <DialogDescription>
            CSV, JSON, a Letterboxd / IMDb / Goodreads export or a plain list. AI reads it, fixes what it can and tells
            you what looks wrong. Nothing is saved until you confirm.
          </DialogDescription>
        </DialogHeader>

        {error && <FormBanner message={error} variant="error" />}

        {phase.name === 'pick' && (
          <div className="space-y-3">
            <Button className="w-full sm:w-auto" onClick={() => fileRef.current?.click()}>
              <FileUp /> Choose a file
            </Button>
            <Textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              placeholder={'…or paste a list here, e.g.\nDune Part Two (2024) – watched\nThe Bear S3, watching\nNorwegian Wood, Murakami'}
              rows={6}
            />
            <div className="flex justify-end">
              <Button variant="secondary" disabled={!pasted.trim()} onClick={() => read(pasted)}>
                <Sparkles /> Read with AI
              </Button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.tsv,.txt,.json,.md,.xml,.html,text/*,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) pickFile(f);
              }}
            />
          </div>
        )}

        {phase.name === 'reading' && (
          <div className="flex flex-col items-center gap-3 py-10 text-sm text-stone-300" role="status" aria-live="polite">
            <Spinner className="h-5 w-5" />
            Reading part {Math.min(phase.done + 1, phase.total)} of {phase.total}…
            <div className="h-1 w-48 overflow-hidden rounded-full bg-stone-800">
              <motion.div
                className="h-full bg-[#4fadff]"
                animate={{ width: `${(phase.done / phase.total) * 100}%` }}
                transition={{ duration: 0.4, ease: EASE }}
              />
            </div>
          </div>
        )}

        {phase.name === 'review' && (
          <div className="space-y-3">
            <p className="text-sm text-stone-300">
              <span className="text-stone-50 font-medium">{ready} ready</span>
              {flagged > 0 && <span className="text-amber-300"> · {flagged} with warnings</span>}
              {skipped > 0 && <span className="text-stone-500"> · {skipped} skipped</span>}
            </p>
            {notes.map((n) => (
              <FormBanner key={n} message={n} variant="info" />
            ))}

            <ul className="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
              <AnimatePresence initial={false}>
                {drafts.map((d, i) => {
                  const r = reviewed[i];
                  return (
                    <motion.li
                      key={d.id}
                      layout
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: d.included ? 1 : 0.45, y: 0 }}
                      transition={{ duration: 0.25, ease: EASE }}
                      className={`rounded-[var(--radius-md)] border p-2.5 ${
                        r.error && d.included ? 'border-red-500/40' : r.warnings.length ? 'border-amber-500/30' : 'border-stone-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="checkbox"
                          checked={d.included}
                          onChange={(e) => patch(d.id, { included: e.target.checked })}
                          aria-label={`Import ${d.title}`}
                          className="h-5 w-5 accent-[#4fadff]"
                        />
                        <Input
                          value={d.title}
                          onChange={(e) => patch(d.id, { title: e.target.value })}
                          aria-label="Title"
                          className="h-9 min-w-0 flex-1 basis-48"
                        />
                        <GlideSelect
                          ariaLabel="Type"
                          className="mi-select-touch"
                          value={d.type}
                          onChange={(next) => patch(d.id, { type: next as MediaType })}
                          options={MEDIA_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))}
                        />
                        <Input
                          type="number"
                          inputMode="numeric"
                          value={d.year || ''}
                          placeholder="Year"
                          onChange={(e) => patch(d.id, { year: Number(e.target.value) || 0 })}
                          aria-label="Year"
                          className="h-9 w-20"
                        />
                      </div>
                      {d.included && (r.error || r.warnings.length > 0) && (
                        <ul className="mt-1.5 space-y-0.5 pl-7 text-xs">
                          {r.error && (
                            <li className="flex items-center gap-1 text-red-300"><CircleX className="h-3 w-3" /> Skipped: {r.error}</li>
                          )}
                          {r.warnings.map((w) => (
                            <li key={w} className="flex items-center gap-1 text-amber-300/90"><AlertTriangle className="h-3 w-3" /> {w}</li>
                          ))}
                        </ul>
                      )}
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={reset}>Start over</Button>
              <Button onClick={confirm} disabled={ready === 0}>
                Import {ready} item{ready === 1 ? '' : 's'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
