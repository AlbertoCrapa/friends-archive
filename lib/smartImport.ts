// ============================================
// "Import anything" — pure logic around the AI reader.
//
// A file in any text shape (CSV, TSV, JSON, Letterboxd / Goodreads / IMDb
// exports, a pasted list) is split into small chunks, each chunk is read by
// Gemini server-side (app/api/smart-import), and the rows that come back are
// checked here with the SAME validator as the exact import (parseItem) before
// the member reviews them. What is confirmed goes to the normal import runner,
// which does the provider lookup, merging and duplicate handling.
// ============================================

import type { ItemStatus, MediaType } from '@/types';
import {
  ITEM_STATUSES,
  MEDIA_TYPES,
  PEOPLE_KEY,
  YEAR_KEY,
  itemKey,
  parseItem,
  type ArchiveItem,
} from '@/lib/groupArchive';

// Gemini free tier: ~15 requests a minute and a small daily count shared by the
// whole app. 40 lines a call keeps each answer small and fast; 10 calls caps one
// import at 400 lines (~a minute of reading).
export const LINES_PER_CHUNK = 40;
export const MAX_CHUNK_CHARS = 6000;
export const MAX_CHUNKS = 10;
export const MAX_LINE_CHARS = 500;
/** Rows one AI call may return (a single line can name several works). */
const MAX_ROWS_PER_CHUNK = 100;

/** One work as the AI read it. year 0 / '' mean "not in the data". */
export interface AiRow {
  type: MediaType;
  title: string;
  year: number;
  creator: string;
  status: ItemStatus;
  genre: string;
  link: string;
  warnings: string[];
}

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
const clean = (value: unknown, max: number) =>
  typeof value === 'string' ? value.replace(CONTROL_CHARS, ' ').trim().slice(0, max) : '';

/**
 * The file as a list of lines. JSON becomes one compact object per line (so
 * it can be chunked like a CSV); the first line of a delimited file is kept as
 * the header that every later chunk is sent with.
 */
export function prepareLines(text: string): { header: string | null; lines: string[] } {
  const body = text.replace(/^﻿/, '').trim();
  if (body.startsWith('[') || body.startsWith('{')) {
    try {
      const data: unknown = JSON.parse(body);
      const list = Array.isArray(data)
        ? data
        : Object.values(data as Record<string, unknown>)
            .filter(Array.isArray)
            .sort((a, b) => b.length - a.length)[0];
      if (list && list.length > 0) {
        return { header: null, lines: list.map((entry) => JSON.stringify(entry).slice(0, MAX_LINE_CHARS)) };
      }
    } catch {
      // Not JSON after all: read it as text.
    }
  }
  const lines = body
    .split(/\r?\n/)
    .map((line) => line.trim().slice(0, MAX_LINE_CHARS))
    .filter(Boolean);
  const header = lines.length > 1 && /[\t,;|]/.test(lines[0]) ? lines[0] : null;
  return { header, lines };
}

/** Lines grouped into AI-sized chunks. `used` < lines.length means the file was cut. */
export function chunkLines(lines: string[]): { chunks: string[][]; used: number } {
  const chunks: string[][] = [];
  let current: string[] = [];
  let chars = 0;
  let used = 0;
  for (const line of lines) {
    if (current.length === LINES_PER_CHUNK || chars + line.length > MAX_CHUNK_CHARS) {
      chunks.push(current);
      current = [];
      chars = 0;
      if (chunks.length === MAX_CHUNKS) return { chunks, used };
    }
    current.push(line);
    chars += line.length + 1;
    used += 1;
  }
  if (current.length > 0) chunks.push(current);
  return { chunks, used };
}

/**
 * The model's answer made safe: known types and statuses only, bounded
 * strings, and a link kept only if it appears verbatim in the text it read
 * (a model must not invent provider ids).
 */
export function sanitizeAiRows(raw: unknown, source: string): AiRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: AiRow[] = [];
  for (const r of raw.slice(0, MAX_ROWS_PER_CHUNK)) {
    const title = clean(r?.title, 300);
    if (!title || !MEDIA_TYPES.includes(r?.type)) continue;
    const link = clean(r?.link, 300);
    rows.push({
      type: r.type,
      title,
      year: Number.isInteger(r?.year) && r.year >= 1800 && r.year <= 2100 ? r.year : 0,
      creator: clean(r?.creator, 200),
      status: ITEM_STATUSES.includes(r?.status) ? r.status : 'plan_to_consume',
      genre: clean(r?.genre, 100),
      link: link && source.includes(link) ? link : '',
      warnings: Array.isArray(r?.warnings)
        ? r.warnings.map((w: unknown) => clean(w, 140)).filter(Boolean).slice(0, 4)
        : [],
    });
  }
  return rows;
}

export interface DraftRow extends AiRow {
  id: number;
  included: boolean;
}

export interface ReviewedRow {
  /** Ready to import; null when the row is skipped. */
  item: ArchiveItem | null;
  /** Why it is skipped. */
  error: string | null;
  warnings: string[];
  /** Same title + type already in the group: the import only fills its gaps. */
  existing: boolean;
}

function toItem(row: AiRow, withLink: boolean) {
  const metadata: Record<string, unknown> = {};
  if (row.year) metadata[YEAR_KEY[row.type]] = row.year;
  if (row.creator) metadata[PEOPLE_KEY[row.type]] = row.creator;
  const link = withLink && row.link ? (row.link.startsWith('http') ? { external_url: row.link } : { external_id: row.link }) : {};
  return parseItem({ title: row.title, type: row.type, status: row.status, genre: row.genre, metadata, ...link });
}

/**
 * Every draft checked with the exact import's own validator, in order. A bad
 * link alone never costs the row (it is dropped with a warning); a duplicate
 * inside the file keeps the first occurrence.
 */
export function reviewRows(drafts: DraftRow[], existingKeys: Set<string>): ReviewedRow[] {
  const seen = new Map<string, number>();
  return drafts.map((row, index) => {
    const warnings = [...row.warnings];
    if (!row.included) return { item: null, error: 'Dropped by you', warnings, existing: false };

    let result = toItem(row, true);
    if ('reason' in result && row.link) {
      const reason = result.reason;
      result = toItem(row, false);
      if (!('reason' in result)) warnings.push(`Link ignored (${reason})`);
    }
    if ('reason' in result) return { item: null, error: result.reason, warnings, existing: false };

    const key = itemKey(result.item.title, result.item.type);
    const first = seen.get(key);
    if (first !== undefined) return { item: null, error: `Duplicate of row ${first}`, warnings, existing: false };
    seen.set(key, index + 1);

    if (!row.year && !result.item.external_id) warnings.push('Year missing: the online match may be less precise');
    const existing = existingKeys.has(key);
    if (existing) warnings.push('Already in this group: only missing details will be filled');
    return { item: result.item, error: null, warnings, existing };
  });
}
