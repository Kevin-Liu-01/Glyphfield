import { describe, expect, it, vi } from 'vitest';

import { canvasTextRangeRect } from '../canvasTextLayout';
import { fc } from './property';

function rect(x: number, y: number, width: number, height: number): DOMRect {
  return { bottom: y + height, height, left: x, right: x + width, top: y, width, x, y, toJSON: () => ({}) } as DOMRect;
}

// Safari's soft-wrap caret is zero-width; collapsed or empty fragments are zero in one axis.
const extentArb = fc.oneof(
  fc.constantFrom(0, -0, -1, Number.NaN),
  fc.double({ max: 400, min: 0.001, noNaN: true }),
);

const rectArb = fc.tuple(
  fc.double({ max: 2_000, min: -2_000, noNaN: true }),
  fc.double({ max: 2_000, min: -2_000, noNaN: true }),
  extentArb,
  extentArb,
).map(([x, y, width, height]) => rect(x, y, width, height));

describe('bug 59819f6-a: a text range resolves to its first painted fragment', () => {
  it('returns the first rect with ink, never the union, and the union only when nothing is painted', () => {
    fc.assert(fc.property(fc.array(rectArb, { maxLength: 6 }), rectArb, (rects, unionSource) => {
      // A distinct object, so returning the union can never pass for returning a fragment.
      const union = { ...unionSource } as DOMRect;
      const getBoundingClientRect = vi.fn(() => union);
      const range = { getBoundingClientRect, getClientRects: () => rects as unknown as DOMRectList };
      const painted = rects.find(({ height, width }) => width > 0 && height > 0);

      const result = canvasTextRangeRect(range);

      if (painted) {
        expect(result).toBe(painted);
        expect(getBoundingClientRect).not.toHaveBeenCalled();
      } else {
        expect(result).toBe(union);
      }
    }));
  });

  it('ignores a zero-width caret on the previous line before a wrapped glyph', () => {
    fc.assert(fc.property(rectArb, rectArb, fc.double({ max: 400, min: 0.001, noNaN: true }), fc.double({ max: 400, min: 0.001, noNaN: true }), (caretSource, glyphSource, width, height) => {
      const caret = rect(caretSource.x, caretSource.y, 0, height);
      const glyph = rect(glyphSource.x, glyphSource.y, width, height);
      const union = rect(Math.min(caret.x, glyph.x), Math.min(caret.y, glyph.y), Math.abs(caret.x - glyph.x) + width, Math.abs(caret.y - glyph.y) + height);
      expect(canvasTextRangeRect({ getBoundingClientRect: () => union, getClientRects: () => [caret, glyph] as unknown as DOMRectList })).toBe(glyph);
    }));
  });
});
