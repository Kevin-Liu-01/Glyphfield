import { describe, expect, it } from 'vitest';

import { LIVE_MATERIAL_OPTIONS, type LiveMaterialId } from '../liveMaterials';
import { buildShaderSequenceTimeline, shaderSequenceDurationMs, shaderSequenceMaterialIds } from '../shaderSequence';
import { fc } from './property';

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

// Lane C: fixed bugs as properties (bug-properties/RESULTS.md).

// The capability model arrived with this fix. Before it, Fluid was the one stateful engine,
// so the parent commit (which has no such module) is checked against that id alone.
const capabilities = await import('../shaderMotionCapabilities').catch(() => undefined);

function isStateful(id: LiveMaterialId): boolean {
  return id === 'pavel-fluid-energy' || capabilities?.getShaderMotionCapabilities(id).motionModel === 'stateful';
}

describe('bug eb50fc0-j: automatic sequence intros never use a stateful shader', () => {
  it('no intro cut is a stateful simulation, for any final material, cut count or offset', () => {
    const finalArb = fc.constantFrom(...LIVE_MATERIAL_OPTIONS.map(({ id }) => id));
    const cutCountArb = fc.oneof(fc.integer({ max: 14, min: 6 }), fc.double({ max: 14, min: 6, noNaN: true }));
    const offsetArb = fc.oneof(fc.integer({ max: 1_000, min: -1_000 }), fc.double({ max: 1_000, min: -1_000, noNaN: true }));
    fc.assert(fc.property(finalArb, cutCountArb, offsetArb, (finalId, cutCount, offset) => {
      const materials = shaderSequenceMaterialIds(finalId, cutCount, undefined, offset);
      expect(materials.at(-1)).toBe(finalId);
      materials.slice(0, -1).forEach((id) => expect(isStateful(id), id).toBe(false));
    }));
  });
});
