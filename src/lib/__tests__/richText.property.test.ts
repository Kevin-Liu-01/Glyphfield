import { describe, expect, it } from 'vitest';

import {
  clearTextStyleProperties,
  editTextRuns,
  formatTextRange,
  INLINE_TEXT_KEYS,
  textStyleSegments,
  validateTextStyleRuns,
  withFontChoice,
  type InlineTextStyle,
  type TextStyleRun,
} from '../richText';
import { inlineStyleArb, nonEmptyStyleArb, rangeArb, textWithRunsArb } from './arbitraries/richText';
import { fc } from './property';

// Invariants RT-01 to RT-05 in invariants/INVARIANTS.md.

/** The style at one offset, compared by value over the inline keys. */
function styleAt(runs: readonly TextStyleRun[], offset: number): Record<string, unknown> {
  const merged: InlineTextStyle = Object.assign({}, ...runs.filter(({ end, start }) => start <= offset && end > offset).map(({ style }) => style));
  return Object.fromEntries(INLINE_TEXT_KEYS.flatMap((key) => merged[key] === undefined ? [] : [[key, merged[key]]]));
}

const formatCase = textWithRunsArb.chain(({ runs, value }) => fc.tuple(fc.constant(value), fc.constant(runs), rangeArb(value.length), inlineStyleArb));

describe('INV RT-01 and RT-02: formatting', () => {
  it('returns valid runs that apply the patch inside the range and nothing outside it', () => {
    fc.assert(fc.property(formatCase, ([value, runs, range, patch]) => {
      const next = formatTextRange(value, runs, range, patch);
      expect(() => validateTextStyleRuns(next, value)).not.toThrow();
      for (let offset = 0; offset < value.length; offset += 1) {
        const inside = offset >= range.start && offset < range.end;
        const expected = inside ? styleAt([{ end: offset + 1, start: offset, style: { ...styleAt(runs, offset), ...withFontChoice(patch) } }], offset) : styleAt(runs, offset);
        expect(styleAt(next, offset), `offset ${offset}`).toEqual(expected);
      }
    }));
  });

  it('is idempotent', () => {
    fc.assert(fc.property(formatCase, ([value, runs, range, patch]) => {
      const once = formatTextRange(value, runs, range, patch);
      expect(formatTextRange(value, once, range, patch)).toEqual(once);
    }));
  });
});

const editCase = textWithRunsArb.chain(({ runs, value }) => fc.tuple(
  fc.constant(value),
  fc.constant(runs),
  rangeArb(value.length),
  fc.string({ maxLength: 6 }),
));

describe('INV RT-03: editing text keeps formatting', () => {
  it('keeps the style of untouched characters and gives inserted ones the insertion style', () => {
    fc.assert(fc.property(editCase, ([previous, runs, selection, inserted]) => {
      const next = previous.slice(0, selection.start) + inserted + previous.slice(selection.end);
      const result = editTextRuns(previous, next, runs, selection) ?? [];
      expect(() => validateTextStyleRuns(result, next)).not.toThrow();
      if (previous === next) return;
      for (let offset = 0; offset < selection.start; offset += 1) expect(styleAt(result, offset)).toEqual(styleAt(runs, offset));
      const delta = inserted.length - (selection.end - selection.start);
      for (let offset = selection.end; offset < previous.length; offset += 1) expect(styleAt(result, offset + delta)).toEqual(styleAt(runs, offset));
      const insertionPoint = selection.end > selection.start ? selection.start : Math.max(0, selection.start - 1);
      for (let offset = selection.start; offset < selection.start + inserted.length; offset += 1) {
        expect(styleAt(result, offset)).toEqual(styleAt(runs, insertionPoint));
      }
    }));
  });

  it('returns valid runs when it has to infer the edit without a selection', () => {
    fc.assert(fc.property(editCase, ([previous, runs, selection, inserted]) => {
      const next = previous.slice(0, selection.start) + inserted + previous.slice(selection.end);
      expect(() => validateTextStyleRuns(editTextRuns(previous, next, runs) ?? [], next)).not.toThrow();
    }));
  });

  it('returns valid runs even for a selection that reaches past the old text', () => {
    fc.assert(fc.property(editCase, fc.integer({ max: 8, min: 1 }), ([previous, runs, selection, inserted], overshoot) => {
      const next = previous.slice(0, selection.start) + inserted + previous.slice(selection.end);
      const stale = { end: selection.end + overshoot, start: selection.start };
      expect(() => validateTextStyleRuns(editTextRuns(previous, next, runs, stale) ?? [], next)).not.toThrow();
    }));
  });
});

describe('INV RT-04: clearing styles', () => {
  it('removes exactly the patched keys and keeps the runs valid', () => {
    fc.assert(fc.property(textWithRunsArb, nonEmptyStyleArb, ({ runs, value }, patch) => {
      const cleared = clearTextStyleProperties(runs, patch)!;
      expect(() => validateTextStyleRuns(cleared, value)).not.toThrow();
      const removed = Object.keys(withFontChoice(patch));
      for (let offset = 0; offset < value.length; offset += 1) {
        const before = styleAt(runs, offset);
        const after = styleAt(cleared, offset);
        for (const key of INLINE_TEXT_KEYS) expect(after[key]).toBe(removed.includes(key) ? undefined : before[key]);
      }
    }));
  });
});

describe('INV RT-05: segments partition the text', () => {
  it('covers [0, length] with contiguous, non-empty segments', () => {
    fc.assert(fc.property(textWithRunsArb, ({ runs, value }) => {
      const segments = textStyleSegments(value, runs);
      if (!value.length) {
        expect(segments).toEqual([]);
        return;
      }
      expect(segments[0]!.start).toBe(0);
      expect(segments.at(-1)!.end).toBe(value.length);
      segments.forEach((segment, index) => {
        expect(segment.end).toBeGreaterThan(segment.start);
        if (index > 0) expect(segment.start).toBe(segments[index - 1]!.end);
      });
    }));
  });
});
