import { describe, expect, it } from 'vitest';

import { clampShaderZoom, formatShaderZoom, SHADER_ZOOM_MAX, SHADER_ZOOM_MIN } from '../shaderZoom';
import { fc } from './property';

function readout(label: string): number {
  expect(label.endsWith('×')).toBe(true);
  return Number(label.slice(0, -1));
}

describe('bug 70d3688-d: the zoom readout keeps two decimals at every zoom', () => {
  it('a zoom with at most two decimals reads back exactly', () => {
    const hundredths = fc.integer({ max: SHADER_ZOOM_MAX * 100, min: SHADER_ZOOM_MIN * 100 });
    fc.assert(fc.property(hundredths, (steps) => {
      const zoom = steps / 100;
      expect(readout(formatShaderZoom(zoom))).toBe(zoom);
    }));
  });

  it('any number reads back within half a hundredth of the clamped zoom', () => {
    const anyNumber = fc.oneof(
      fc.double({ max: SHADER_ZOOM_MAX, min: SHADER_ZOOM_MIN, noNaN: true }),
      fc.double(),
    );
    fc.assert(fc.property(anyNumber, (value) => {
      expect(Math.abs(readout(formatShaderZoom(value)) - clampShaderZoom(value))).toBeLessThanOrEqual(0.005 + 1e-12);
    }));
  });
});
