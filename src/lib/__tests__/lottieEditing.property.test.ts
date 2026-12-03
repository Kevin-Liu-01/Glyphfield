import { describe, expect, it } from 'vitest';

import {
  appendLottieMarker,
  listLottieMarkers,
  type LottieMarker,
  MAX_LOTTIE_MARKERS,
  normalizeLottieEdits,
} from '../lottieEditing';
import { fc } from './property';

// Invariant SZ-06 in invariants/INVARIANTS.md.

const markerName = fc.string({ maxLength: 80 }).filter((name) => name.trim().length > 0);

describe('INV SZ-06: the normalizer accepts what the Lottie UI keeps, idempotently', () => {
  it('trims marker names to at most 64 characters with no outer spaces, and is a fixed point', () => {
    fc.assert(fc.property(fc.array(fc.record({ frame: fc.nat(1_000), name: markerName }), { maxLength: 5 }), (markers) => {
      const once = normalizeLottieEdits({ markers });
      for (const { name } of once.markers!) {
        expect(name.length).toBeGreaterThan(0);
        expect(name.length).toBeLessThanOrEqual(64);
        expect(name).toBe(name.trim());
      }
      expect(normalizeLottieEdits(once)).toEqual(once);
    }), { examples: [[[{ frame: 0, name: `${'x'.repeat(63)} y` }]]] });
  });

  it('accepts every marker an animation file lists', () => {
    const authored = fc.array(fc.record({ cm: fc.option(fc.string({ maxLength: 70 }), { nil: undefined }), dr: fc.double({ noNaN: true }), tm: fc.double({ max: 500, min: -500, noNaN: true }) }), { maxLength: 5 });
    fc.assert(fc.property(authored, (markers) => {
      expect(() => normalizeLottieEdits({ markers: listLottieMarkers({ markers } as never) })).not.toThrow();
    }));
  });
});

// Lane C: fixed bugs as properties (bug-properties/RESULTS.md).

/** Markers a saved draft accepts: a non-blank name and non-negative frame and duration. */
const markerArb: fc.Arbitrary<LottieMarker> = fc.record({
  duration: fc.nat({ max: 600 }),
  frame: fc.nat({ max: 600 }),
  name: fc.string({ maxLength: 12, minLength: 1 }).filter((name) => name.trim().length > 0),
});

/** Marker lists up to the limit, weighted toward a full or nearly full list. */
const markerListArb: fc.Arbitrary<LottieMarker[]> = fc.oneof(
  fc.constantFrom(MAX_LOTTIE_MARKERS, MAX_LOTTIE_MARKERS - 1),
  fc.integer({ max: MAX_LOTTIE_MARKERS, min: 0 }),
).chain((length) => fc.array(markerArb, { maxLength: length, minLength: length }));

describe('bug 110be86-c: Add marker stops at the 64 markers a saved draft restores', () => {
  it('appending one marker grows the list by one up to 64, keeps a full list as it is, and the draft still restores', () => {
    fc.assert(fc.property(markerListArb, markerArb, (markers, marker) => {
      const before = [...markers];
      const next = appendLottieMarker(markers, marker);
      expect(next).toHaveLength(Math.min(markers.length + 1, MAX_LOTTIE_MARKERS));
      if (markers.length >= MAX_LOTTIE_MARKERS) expect(next).toBe(markers);
      else expect(next).toEqual([...markers, marker]);
      expect(markers).toEqual(before);
      expect(() => normalizeLottieEdits({ markers: [...next] })).not.toThrow();
    }));
  });

  it('pressing Add marker any number of times never produces a draft that fails to restore', () => {
    fc.assert(fc.property(markerListArb, fc.array(markerArb, { maxLength: 8, minLength: 1 }), (markers, added) => {
      const next = added.reduce<readonly LottieMarker[]>((list, marker) => appendLottieMarker(list, marker), markers);
      expect(next.length).toBeLessThanOrEqual(MAX_LOTTIE_MARKERS);
      expect(normalizeLottieEdits({ markers: [...next] }).markers).toHaveLength(next.length);
    }));
  });
});
