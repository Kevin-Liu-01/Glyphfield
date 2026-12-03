import { describe, expect, it } from 'vitest';

import type { LiveMaterialId } from '../liveMaterials';
import { buildShaderSequenceTimeline, shaderSequenceDurationMs } from '../shaderSequence';

// Invariant SZ-25 in invariants/INVARIANTS.md, exhaustive over 2 to 14 cuts and both paces.

describe('INV SZ-25: the shader sequence timeline', () => {
  it('starts at 0, is contiguous and has positive durations', () => {
    for (let cuts = 2; cuts <= 14; cuts += 1) {
      for (const pace of ['even', 'accelerating'] as const) {
        const ids = Array.from({ length: cuts }, (_, index) => `material-${index}` as LiveMaterialId);
        const timeline = buildShaderSequenceTimeline(ids, { pace });
        expect(timeline[0]!.startMs).toBe(0);
        timeline.forEach((segment, index) => {
          expect(segment.durationMs, `${cuts}/${pace}/${index}`).toBeGreaterThan(0);
          expect(segment.endMs).toBe(segment.startMs + segment.durationMs);
          if (index > 0) expect(segment.startMs).toBe(timeline[index - 1]!.endMs);
        });
        expect(shaderSequenceDurationMs(timeline)).toBe(timeline.at(-1)!.endMs);
      }
    }
  });
});
