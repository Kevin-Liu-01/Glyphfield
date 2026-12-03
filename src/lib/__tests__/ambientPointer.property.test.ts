// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { driveAmbientPointer } from '../ambientPointer';
import { fc } from './property';

const HOLD_MS = 1_500;

let clock = 0;

beforeEach(() => {
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/**
 * happy-dom has no isTrusted, so every event it dispatches reads as synthetic.
 * A person's move is a trusted pointermove followed by a trusted mousemove.
 */
function realPointerMove(x: number, y: number) {
  for (const event of [
    new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y }),
    new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }),
  ]) {
    Object.defineProperty(event, 'isTrusted', { value: true });
    window.dispatchEvent(event);
  }
}

function surface(bounds: { height: number; left: number; top: number; width: number }) {
  const element = document.createElement('div');
  document.body.append(element);
  const rect = {
    ...bounds,
    bottom: bounds.top + bounds.height,
    right: bounds.left + bounds.width,
    x: bounds.left,
    y: bounds.top,
  };
  element.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect }) as DOMRect;
  return { element, rect };
}

const boundsArb = fc.record({
  height: fc.integer({ max: 800, min: 1 }),
  left: fc.integer({ max: 1_500, min: -500 }),
  top: fc.integer({ max: 1_500, min: -500 }),
  width: fc.integer({ max: 800, min: 1 }),
});

/** Where the real pointer goes: anywhere on the page, or inside the surface (edges included). */
const pointerArb = fc.oneof(
  fc.record({ kind: fc.constant('absolute' as const), x: fc.integer({ max: 2_500, min: -1_000 }), y: fc.integer({ max: 2_500, min: -1_000 }) }),
  fc.record({ fx: fc.double({ max: 1, min: 0, noNaN: true }), fy: fc.double({ max: 1, min: 0, noNaN: true }), kind: fc.constant('relative' as const) }),
);

const elapsedArb = fc.oneof(
  fc.integer({ max: 3_000, min: 0 }),
  fc.constantFrom(0, 1, HOLD_MS - 1, HOLD_MS - 0.001, HOLD_MS, HOLD_MS + 1, 2_499, 2_500),
);

const outsideArb = fc.record({
  along: fc.integer({ max: 2_500, min: -1_000 }),
  distance: fc.integer({ max: 1_000, min: 1 }),
  side: fc.constantFrom('left' as const, 'right' as const, 'above' as const, 'below' as const),
});

describe('bug bcf59a6: the ambient cursor yields only while the real pointer is over its surface', () => {
  it('keeps driving right after a real move anywhere outside the surface', () => {
    fc.assert(fc.property(boundsArb, outsideArb, elapsedArb, fc.double({ max: 60, min: 0, noNaN: true }), (bounds, outside, elapsed, time) => {
      clock += 100_000;
      const { element, rect } = surface(bounds);
      driveAmbientPointer(element, time);
      const x = outside.side === 'left' ? rect.left - outside.distance : outside.side === 'right' ? rect.right + outside.distance : outside.along;
      const y = outside.side === 'above' ? rect.top - outside.distance : outside.side === 'below' ? rect.bottom + outside.distance : outside.along;
      clock += 16;
      realPointerMove(x, y);
      clock += elapsed;
      expect(driveAmbientPointer(element, time + 1)).toBe(true);
      element.remove();
    }));
  });

  it('declines to drive within 1.5 s of a real move exactly when that move was inside the surface', () => {
    fc.assert(fc.property(boundsArb, pointerArb, elapsedArb, fc.double({ max: 60, min: 0, noNaN: true }), (bounds, pointer, elapsed, time) => {
      // Each case starts long after the previous one's real move.
      clock += 100_000;
      const { element, rect } = surface(bounds);
      // Drive once first: the surface's listeners exist only once it is being driven.
      driveAmbientPointer(element, time);

      const x = pointer.kind === 'relative' ? rect.left + pointer.fx * rect.width : pointer.x;
      const y = pointer.kind === 'relative' ? rect.top + pointer.fy * rect.height : pointer.y;
      clock += 16;
      realPointerMove(x, y);
      clock += elapsed;

      const inside = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
      expect(driveAmbientPointer(element, time + 1)).toBe(elapsed >= HOLD_MS || !inside);
      element.remove();
    }));
  });
});
