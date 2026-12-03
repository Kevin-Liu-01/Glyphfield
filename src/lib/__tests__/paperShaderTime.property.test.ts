import { describe, expect, it } from 'vitest';

import type { LiveMaterialFrameState } from '../liveMaterialPreview';
import { liveMaterialMotionTimeMs, PAPER_LIVE_MATERIAL_DEFINITIONS, type PaperLiveMaterialId } from '../liveMaterials';
import { resolvePaperShaderFrame } from '../paperShaderTime';
import { fc } from './property';

const materialIdArb = fc.constantFrom(...PAPER_LIVE_MATERIAL_DEFINITIONS.slice(0, 6).map(({ id }) => id));
const timeArb = fc.double({ max: 1e7, min: 0, noNaN: true });

/** A Paper preset as the shader definitions carry it: a finite speed and frame, or none. */
const presetArb = fc.record({
  frame: fc.oneof(fc.double({ max: 1e6, min: -1e6, noNaN: true }), fc.constant(undefined), fc.constant('300')),
  speed: fc.oneof(fc.double({ max: 4, min: -1, noNaN: true }), fc.constant(0), fc.constant(undefined), fc.constant('fast')),
}, { requiredKeys: [] });

/** A saved native Paper anchor: version 1 or 2, owned by the material or by no material. */
function paperAnchorArb(materialId: PaperLiveMaterialId): fc.Arbitrary<LiveMaterialFrameState> {
  return fc.record({
    // -0 + 0 is +0: a saved -0 frame is frame 0, and Object.is would tell them apart.
    frame: fc.double({ max: 1e9, min: -1e9, noNaN: true }).map((frame) => frame + 0),
    owner: fc.constantFrom('absent', 'empty', 'match'),
    timelineTimeMs: timeArb,
    version: fc.constantFrom(1 as const, 2 as const),
  }).map(({ owner, ...state }) => ({
    ...state,
    engine: 'paper' as const,
    ...(owner === 'absent' ? {} : { materialId: owner === 'empty' ? '' : materialId }),
  }));
}

const caseArb = materialIdArb.chain((materialId) => fc.record({
  frameState: paperAnchorArb(materialId),
  materialId: fc.constant(materialId),
  preserveGeometry: fc.boolean(),
  preset: presetArb,
  speed: fc.oneof(fc.double(), fc.double({ max: 3, min: 0, noNaN: true })),
  timeMs: timeArb,
}));

function motionSpeed(preset: { speed?: unknown }): number {
  const presetSpeed = typeof preset.speed === 'number' ? preset.speed : 1;
  return presetSpeed > 0 ? presetSpeed : 0.35;
}

function expectClose(actual: number, expected: number) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(expected)));
}

describe('bug 7f99591-m: a Paper redraw resumes from the native frame on screen', () => {
  it('returns the saved frame at the saved timeline time', () => {
    fc.assert(fc.property(caseArb, ({ frameState, ...options }) => {
      expect(resolvePaperShaderFrame({ ...options, frameState, timeMs: frameState.timelineTimeMs })).toBe(frameState.frame);
    }));
  });

  it('advances from the saved frame by the motion time elapsed since the saved time', () => {
    fc.assert(fc.property(caseArb, ({ frameState, preserveGeometry, preset, speed, ...options }) => {
      const motionTime = (timeMs: number) => preserveGeometry ? timeMs : liveMaterialMotionTimeMs(timeMs, speed);
      const expected = frameState.frame
        + (motionTime(options.timeMs) - motionTime(frameState.timelineTimeMs)) * motionSpeed(preset);
      expectClose(resolvePaperShaderFrame({ ...options, frameState, preserveGeometry, preset, speed }), expected);
    }));
  });
});
