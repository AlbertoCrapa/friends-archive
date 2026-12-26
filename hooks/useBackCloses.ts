'use client';

import { useEffect, useRef } from 'react';

// ============================================================================
// Back closes what is on top.
//
// On a phone a dialog is a screen, and the back gesture is how you leave one. A
// dialog that is not in the history answers it by leaving the page underneath.
// So each open dialog stands on a history entry of its own: back steps off the
// top one and closes that dialog only. Closing by hand steps off it as well.
//
// This is the only code that adds or removes those entries. `layers` is what is
// open, `depth` is how many of our entries the browser stands on, and settle()
// makes the second match the first. It runs a beat late, so one dialog closing
// as another opens costs nothing.
// ============================================================================

interface Layer {
  close: () => void;
  /** The title this sheet is about: kept in the address, so it can be shared. */
  item?: string;
}

const layers: Layer[] = [];
let depth = 0;
/** The page our entries belong to. */
let page = '';
/** A step back we took ourselves is on its way. */
let stepping = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const markOf = (state: unknown) => (state as { sheets?: number } | null)?.sheets ?? 0;
const hasItem = () => new URLSearchParams(window.location.search).has('item');

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(settle);
}

function settle() {
  if (stepping) return; // onPop comes back here
  const { history, location } = window;
  if (location.pathname !== page) {
    // First run, or a link inside a sheet was followed: these entries are not ours.
    page = location.pathname;
    depth = markOf(history.state);
  }
  if (depth > layers.length) {
    stepping = true;
    history.go(layers.length - depth);
    return;
  }
  // The router's own data in the state is carried along: without it, back reloads.
  while (depth < layers.length) {
    // A router refresh drops the mark. Put it back before standing on it.
    if (depth) history.replaceState({ ...history.state, sheets: depth }, '');
    depth += 1;
    history.pushState({ ...history.state, sheets: depth }, '', address(depth));
  }
  if (depth && address(depth) !== location.href) history.replaceState({ ...history.state, sheets: depth }, '', address(depth));
}

function address(upTo: number): string {
  const url = new URL(window.location.href);
  const item = layers.slice(0, upTo).reverse().find((l) => l.item)?.item;
  if (item) url.searchParams.set('item', item);
  else url.searchParams.delete('item');
  return url.href;
}

function onPop(event: PopStateEvent) {
  const ours = stepping;
  const samePage = window.location.pathname === page;
  stepping = false;
  depth = markOf(event.state);
  page = window.location.pathname;

  if (samePage && (ours || layers.length > depth)) {
    // Same page, one dialog fewer: nothing for the router to do, and telling it
    // would cancel a refresh in flight.
    event.stopImmediatePropagation();
    if (!ours) for (const layer of layers.slice(depth).reverse()) layer.close();
    schedule();
  } else if (depth && !hasItem()) {
    // Back from a page that was opened inside a dialog long gone: step over its
    // entry. With ?item= the archive opens that sheet again instead.
    schedule();
  }
}

if (typeof window !== 'undefined') {
  // Capture, to run before the router's own listener.
  window.addEventListener('popstate', onPop, true);
  if (markOf(window.history.state) && !hasItem()) schedule();
}

/** For the hook, and for the test: open a layer, get back what closes it. */
export function addLayer(layer: Layer): () => void {
  layers.push(layer);
  schedule();
  return () => {
    layers.splice(layers.indexOf(layer), 1);
    schedule();
  };
}

/** While `open`, the back button or gesture calls `close` instead of leaving the page. */
export function useBackCloses(open: boolean, close: () => void, item?: string) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => (open ? addLayer({ close: () => latest.current(), item }) : undefined), [open, item]);
}
