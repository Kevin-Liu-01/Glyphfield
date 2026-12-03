import { describe, expect, it } from 'vitest';

import { listLottieMarkers, normalizeLottieEdits } from '../lottieEditing';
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
