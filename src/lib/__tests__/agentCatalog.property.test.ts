import { describe, expect, it } from 'vitest';

import { AGENT_SHADER_LIBRARY } from '../agentCatalog';
import { liveMaterialMotionRate } from '../liveMaterials';
import { fc } from './property';

describe('bug e5190e0-b: the published speed maximum is where motion stops getting faster', () => {
  const maximum = AGENT_SHADER_LIBRARY.controls.speed.maximum;
  const topRate = liveMaterialMotionRate(maximum);

  it('every speed below the maximum is slower, and every speed above it is no faster', () => {
    // Speeds spread evenly over (0, maximum) and beyond it, so the band just below the maximum is drawn often.
    const belowArb = fc.integer({ max: 9_999, min: 1 }).map((step) => (maximum * step) / 10_000);
    const aboveArb = fc.double({ max: 1_000, min: maximum, noNaN: true });
    fc.assert(fc.property(belowArb, aboveArb, (below, above) => {
      expect(liveMaterialMotionRate(below)).toBeLessThan(topRate);
      expect(liveMaterialMotionRate(above)).toBe(topRate);
    }));
  });
});
