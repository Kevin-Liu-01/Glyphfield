import { describe, expect, it } from 'vitest';

import { resolveExportDimensions, resolveSeamlessLoopOverlapFrames } from '../canvasExport';
import { fc } from './property';

// Invariants XP-06 and XP-11 in invariants/INVARIANTS.md.

describe('INV XP-11: export dimensions are even and at least 2', () => {
  it('rounds every artboard aspect and width to even sizes inside the limits', () => {
    const side = fc.integer({ max: 4096, min: 120 });
    fc.assert(fc.property(side, side, fc.double({ max: 5_000, min: 0, noNaN: true }), (aspectWidth, aspectHeight, width) => {
      const size = resolveExportDimensions({ aspectHeight, aspectWidth, width });
      expect(size.width % 2 === 0 && size.height % 2 === 0).toBe(true);
      expect(size.width >= 320 && size.width <= 3840 && size.height >= 2).toBe(true);
    }), { numRuns: 500 });
  });
});

describe('INV XP-06: the seamless-loop overlap stays within its memory cap', () => {
  it('holds at most 96 MiB of frames unless a single frame is larger', () => {
    const fps = fc.constantFrom(12, 15, 24, 30, 60);
    const durationMs = fc.constantFrom(1200, 1600, 2400, 4000);
    const side = fc.integer({ max: 8192, min: 2 });
    fc.assert(fc.property(durationMs, fps, side, side, (duration, rate, width, height) => {
      const frames = resolveSeamlessLoopOverlapFrames({ durationMs: duration, fps: rate, height, width });
      expect(frames).toBeGreaterThanOrEqual(1);
      if (frames > 1) expect(frames * width * height * 4).toBeLessThanOrEqual(96 * 1024 * 1024);
    }));
  });
});
