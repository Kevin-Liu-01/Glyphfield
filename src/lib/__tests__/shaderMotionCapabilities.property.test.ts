import { describe, expect, it } from 'vitest';

import { AGENT_SHADER_LIBRARY } from '../agentCatalog';
import { LIVE_MATERIAL_OPTIONS } from '../liveMaterials';
import { getShaderEffect } from '../shaderEffects';
import { getShaderMotionCapabilities } from '../shaderMotionCapabilities';
import { fc } from './property';

const ANALYTIC_LOOP_IDS = new Set(['paper-dithering-sine-wave', 'paper-dithering-ripple', 'paper-dithering-swirl']);
const canonicalIdArb = fc.constantFrom(...LIVE_MATERIAL_OPTIONS.map(({ id }) => id));

describe('bug eb50fc0-w: seeking and loops are offered only where shader time allows them', () => {
  it('every catalog shader is seekable exactly when its time is addressable, and loops only what it can', () => {
    fc.assert(fc.property(canonicalIdArb, (id) => {
      const capabilities = getShaderMotionCapabilities(id);
      expect(capabilities.materialId).toBe(id);
      expect(capabilities.supportsPngSnapshot).toBe(true);
      expect(capabilities.supportsEditableSeek).toBe(capabilities.motionModel !== 'static' && capabilities.motionModel !== 'stateful');
      expect(capabilities.loop.kind === 'static').toBe(capabilities.motionModel === 'static');
      if (capabilities.loop.kind === 'analytic-candidate') expect(ANALYTIC_LOOP_IDS.has(id), id).toBe(true);
      if (id === 'pavel-fluid-energy' || getShaderEffect(id)?.stateful) expect(capabilities.motionModel).toBe('stateful');
    }), { numRuns: 1_000 });
  });

  it('the agent catalog publishes the same capabilities for every material', () => {
    const materialArb = fc.constantFrom(...AGENT_SHADER_LIBRARY.materials);
    fc.assert(fc.property(materialArb, (material) => {
      expect(material.motion).toEqual(getShaderMotionCapabilities(material.id));
    }), { numRuns: 500 });
  });
});
