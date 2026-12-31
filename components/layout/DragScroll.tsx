'use client';

import { useEffect } from 'react';
import { snapTarget } from '@/lib/snapTarget';

/** Below this many pixels a press is still a click. */
const SLOP = 6;

/** The scroll positions a row may rest on. A row with one child holds its steps inside it. */
function stepsOf(row: HTMLElement): number[] {
  const max = row.scrollWidth - row.clientWidth;
  const items = row.children.length === 1 ? row.children[0].children : row.children;
  const edge = row.getBoundingClientRect().left + (parseFloat(getComputedStyle(row).scrollPaddingLeft) || 0);
  const steps = [...items].map((item) => Math.min(max, Math.max(0, item.getBoundingClientRect().left - edge + row.scrollLeft)));
  return [...new Set([0, ...steps, max])];
}

/**
 * Every `.swipe-row` can be dragged with the mouse, and glides to the nearest
 * step when let go. Fingers already do this natively (scroll snap), so this
 * only listens to the mouse. One listener for the whole app, mounted once.
 */
export function DragScroll() {
  useEffect(() => {
    let row: HTMLElement | null = null;
    let dragging = false;
    let startX = 0;
    let startLeft = 0;
    let trail: { x: number; t: number }[] = [];
    let settle: (() => void) | null = null;

    const down = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      const found = (event.target as Element).closest?.<HTMLElement>('.swipe-row');
      if (!found || found.scrollWidth <= found.clientWidth + 1) return;
      row = found;
      dragging = false;
      startX = event.clientX;
      startLeft = found.scrollLeft;
      trail = [{ x: event.clientX, t: event.timeStamp }];
    };

    const move = (event: PointerEvent) => {
      if (!row || event.pointerType !== 'mouse') return;
      if (!dragging) {
        if (Math.abs(event.clientX - startX) < SLOP) return;
        dragging = true;
        settle?.();
        startX = event.clientX;
        startLeft = row.scrollLeft;
        // Snap would fight the hand, and the capture keeps the drag alive outside the row.
        row.style.scrollSnapType = 'none';
        row.dataset.dragging = '';
        row.setPointerCapture(event.pointerId);
      }
      row.scrollLeft = startLeft - (event.clientX - startX);
      trail = [...trail.filter((p) => event.timeStamp - p.t < 100), { x: event.clientX, t: event.timeStamp }];
    };

    const up = (event: PointerEvent) => {
      const el = row;
      row = null;
      if (!el || !dragging) return;
      dragging = false;
      delete el.dataset.dragging;
      // The press that ends a drag must not open what is under it.
      const swallow = (click: MouseEvent) => {
        click.preventDefault();
        click.stopPropagation();
      };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true));

      const recent = trail.filter((p) => event.timeStamp - p.t < 100);
      const first = recent[0];
      const v = first && event.timeStamp > first.t ? (first.x - event.clientX) / (event.timeStamp - first.t) : 0;
      const left = snapTarget(stepsOf(el), startLeft, el.scrollLeft, v);
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      // Snap comes back once the row rests on a step, so nothing jumps.
      const done = () => {
        clearTimeout(timer);
        el.removeEventListener('scrollend', done);
        el.style.scrollSnapType = '';
        settle = null;
      };
      const timer = setTimeout(done, 900); // browsers without scrollend
      el.addEventListener('scrollend', done);
      settle = done;
      el.scrollTo({ left, behavior: still ? 'auto' : 'smooth' });
    };

    // Links and pictures would start the browser's own drag and drop.
    const noNativeDrag = (event: DragEvent) => {
      if (row) event.preventDefault();
    };

    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('dragstart', noNativeDrag, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('dragstart', noNativeDrag, true);
    };
  }, []);

  return null;
}
