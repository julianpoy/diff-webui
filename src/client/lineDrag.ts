import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { topOffset } from './scrollAnchor.ts';
import type { LineSide } from './lineSelection.ts';

export type { LineSide };

export interface LinePoint {
  side: LineSide;
  line: number;
}

export interface LineSpan {
  side: LineSide;
  start: number;
  end: number;
}

const edgeZone = 48;
const maxSpeed = 1600;
const maxStep = 100;

export function lineOf(element: Element): LinePoint | null {
  const row = element.closest('.ln');
  if (!(row instanceof HTMLElement)) return null;
  const side = row.dataset['side'];
  const line = Number(row.dataset['line']);
  if ((side !== 'old' && side !== 'new') || !Number.isFinite(line)) return null;
  return { side, line };
}

interface Bounds {
  top: number;
  bottom: number;
}

function bounds(root: Element, scroller: HTMLElement | null): Bounds {
  if (scroller) {
    const box = scroller.getBoundingClientRect();
    return { top: box.top, bottom: box.bottom };
  }
  return { top: stickyBottom(root), bottom: window.innerHeight };
}

function stickyBottom(root: Element): number {
  const header = root
    .closest('.file')
    ?.querySelector('.file-header')
    ?.getBoundingClientRect();
  return Math.max(topOffset(), header?.bottom ?? 0);
}

function edgeSpeed(y: number, { top, bottom }: Bounds): number {
  const above = top + edgeZone - y;
  const below = y - (bottom - edgeZone);
  const depth = Math.max(above, below);
  if (depth <= 0) return 0;
  const speed = Math.min(1, depth / edgeZone) * maxSpeed;
  return above > 0 ? -speed : speed;
}

export function useLineDrag(
  onDone: (
    side: LineSide,
    start: number,
    end: number,
    dragged: boolean,
    detail: { anchor: number; shift: boolean },
  ) => void,
  scrollerRef?: RefObject<HTMLElement | null>,
) {
  const [span, setSpan] = useState<LineSpan | null>(null);
  const done = useRef(onDone);
  const skipClick = useRef(false);
  const stop = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    done.current = onDone;
  });

  useEffect(() => () => stop.current?.(), []);

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    skipClick.current = false;
    if (event.pointerType === 'touch' || event.button !== 0) return;
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-line-add]')) return;
    const gutter = event.target.closest('[data-gutter]');
    const origin = gutter ? lineOf(gutter) : null;
    if (!gutter || !origin) return;
    stop.current?.();

    const root = event.currentTarget;
    const shift = event.shiftKey;
    const scroller = scrollerRef?.current ?? null;
    const target: HTMLElement | Window = scroller ?? window;
    const pointerId = event.pointerId;
    const box = gutter.getBoundingClientRect();
    const x = box.left + box.width / 2;
    let pointerY = event.clientY;
    const startY = event.clientY;
    let travelled = false;
    let current = origin.line;
    let moved = false;
    let frame = 0;
    let last = performance.now();
    let carry = 0;
    root.setPointerCapture(pointerId);
    setSpan({ side: origin.side, start: origin.line, end: origin.line });

    const update = () => {
      const { top, bottom } = bounds(root, scroller);
      const y = Math.min(bottom - 2, Math.max(top + 2, pointerY));
      const hit = document.elementFromPoint(x, y);
      if (!hit || !root.contains(hit)) return;
      const found = lineOf(hit);
      if (!found || found.side !== origin.side || found.line === current)
        return;
      current = found.line;
      moved = true;
      setSpan({
        side: origin.side,
        start: Math.min(origin.line, current),
        end: Math.max(origin.line, current),
      });
    };

    const tick = (now: number) => {
      const elapsed = Math.min(maxStep, Math.max(0, now - last));
      last = now;
      const speed = travelled ? edgeSpeed(pointerY, bounds(root, scroller)) : 0;
      carry = speed === 0 ? 0 : carry + (speed * elapsed) / 1000;
      const step = Math.trunc(carry);
      if (step !== 0) {
        carry -= step;
        target.scrollBy(0, step);
        update();
      }
      frame = requestAnimationFrame(tick);
    };

    const onMove = (next: globalThis.PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      pointerY = next.clientY;
      if (Math.abs(pointerY - startY) > 4) travelled = true;
      update();
    };

    const finish = (commit: boolean) => {
      cleanup();
      setSpan(null);
      skipClick.current = true;
      if (commit)
        done.current(
          origin.side,
          Math.min(origin.line, current),
          Math.max(origin.line, current),
          moved,
          { anchor: origin.line, shift },
        );
    };

    const onUp = (next: globalThis.PointerEvent) => {
      if (next.pointerId === pointerId) finish(true);
    };

    const onCancel = (next: globalThis.PointerEvent) => {
      if (next.pointerId === pointerId) finish(false);
    };

    const onKey = (next: KeyboardEvent) => {
      if (next.key !== 'Escape') return;
      next.preventDefault();
      next.stopPropagation();
      finish(false);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      target.removeEventListener('scroll', update);
      cancelAnimationFrame(frame);
      if (root.hasPointerCapture(pointerId))
        root.releasePointerCapture(pointerId);
      stop.current = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
    target.addEventListener('scroll', update, { passive: true });
    frame = requestAnimationFrame(tick);
    stop.current = cleanup;
  };

  const onMouseDown = (event: MouseEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    if (
      event.target instanceof Element &&
      event.target.closest('[data-gutter]')
    )
      event.preventDefault();
  };

  const takeClick = () => {
    const skip = skipClick.current;
    skipClick.current = false;
    return skip;
  };

  return { span, onPointerDown, onMouseDown, takeClick };
}
