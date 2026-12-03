import { describe, expect, it } from 'vitest';

import { liveMaterialFrameIsDue } from '../liveMaterialRenderBudget';
import { fc } from './property';

const frameRateArb = fc.oneof(fc.double({ max: 60, min: 1, noNaN: true }), fc.constantFrom(1, 24, 30, 59.94, 60));
const lastDrawnArb = fc.double({ max: 1e7, min: 0, minExcluded: true, noNaN: true });
/** Gaps clustered within 2 ms of the frame interval, where vsync jitter lands, plus any gap at all. */
const gapArb = (frameRate: number) => fc.oneof(
  fc.double({ max: 2, min: -2, noNaN: true }).map((jitter) => 1_000 / frameRate + jitter),
  fc.double({ max: 2_000, min: -2_000, noNaN: true }),
);

describe('bug 7f99591-j: a frame is due within 0.75 ms of its interval', () => {
  it('is due exactly when the gap reaches the interval less min(0.75, 50/f)', () => {
    fc.assert(fc.property(
      frameRateArb.chain((frameRate) => fc.tuple(fc.constant(frameRate), lastDrawnArb, gapArb(frameRate))),
      ([frameRate, lastDrawn, gap]) => {
        const time = lastDrawn + gap;
        const expected = time - lastDrawn >= 1_000 / frameRate - Math.min(0.75, 50 / frameRate);
        expect(liveMaterialFrameIsDue(time, lastDrawn, frameRate)).toBe(expected);
      },
    ));
  });

  it('is always due before anything was drawn', () => {
    fc.assert(fc.property(fc.double({ max: 0, noNaN: true }), fc.double({ noNaN: true }), frameRateArb, (lastDrawn, time, frameRate) => {
      expect(liveMaterialFrameIsDue(time, lastDrawn, frameRate)).toBe(true);
    }));
  });

  it('draws every 60 Hz vsync whose timestamp jitters by up to 0.3 ms', () => {
    fc.assert(fc.property(
      fc.double({ max: 1e6, min: 1, noNaN: true }),
      fc.array(fc.double({ max: 0.3, min: -0.3, noNaN: true }), { maxLength: 30, minLength: 2 }),
      (start, jitters) => {
        const stamps = jitters.map((jitter, index) => start + index * 1_000 / 60 + jitter);
        stamps.slice(1).forEach((time, index) => {
          expect(liveMaterialFrameIsDue(time, stamps[index]!, 60)).toBe(true);
        });
      },
    ));
  });
});
