import { describe, expect, it } from 'vitest';

import { canvasViewShortcut } from '@/lib/canvasViewport';
import { fc } from './property';

const keyArb = fc.oneof(
  fc.constantFrom('f', 'F', '+', '=', '-', '−', '_', '0', 'Escape', ' '),
  fc.string({ maxLength: 3 }),
);

const eventArb = fc.record({
  altKey: fc.boolean(),
  ctrlKey: fc.boolean(),
  key: keyArb,
  metaKey: fc.boolean(),
  shiftKey: fc.boolean(),
});

function expectedViewShortcut(event: { altKey: boolean; ctrlKey: boolean; key: string; metaKey: boolean; shiftKey: boolean }) {
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  if (event.key === 'f' && !event.shiftKey) return 'fit';
  if (event.key === '+' || event.key === '=') return 'zoom-in';
  if (event.key === '-') return 'zoom-out';
  return null;
}

describe('bug 3fe1fcc-c: the view menu keys F, + and − are bound', () => {
  it('F fits, + or = zooms in, - zooms out, and modified chords or other keys resolve to nothing', () => {
    fc.assert(fc.property(eventArb, (event) => {
      expect(canvasViewShortcut(event)).toBe(expectedViewShortcut(event));
    }));
  });

  it('every listed view key resolves without a modifier', () => {
    fc.assert(fc.property(fc.constantFrom('f', '+', '=', '-'), fc.boolean(), (key, shiftKey) => {
      // + needs Shift on US layouts and = does not; F is listed unshifted.
      if (key === 'f' && shiftKey) return;
      expect(canvasViewShortcut({ altKey: false, ctrlKey: false, key, metaKey: false, shiftKey })).not.toBeNull();
    }));
  });
});
