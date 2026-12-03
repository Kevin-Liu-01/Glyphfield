import { describe, expect, it } from 'vitest';

import { SHADER_EFFECT_COMPONENTS } from '../shaderEffects';
import { getShaderEffectControls, validateShaderEffectProps } from '../shaderEffectsProps';
import { fc } from './property';

/** Every (effect, control) pair whose default is a number. */
const NUMERIC_CONTROLS = SHADER_EFFECT_COMPONENTS.flatMap(({ id }) => Object.entries(getShaderEffectControls(id) ?? {})
  .filter(([, control]) => typeof control.default === 'number')
  .map(([key]) => ({ id, key })));

const FONT_WEIGHT_EFFECT = 'shader-effects-text';

describe('bug e5190e0-c: every numeric native control declares its range', () => {
  it('every numeric control has a numeric min and max', () => {
    fc.assert(fc.property(fc.constantFrom(...NUMERIC_CONTROLS), ({ id, key }) => {
      const control = getShaderEffectControls(id)?.[key];
      expect(typeof control?.min, `${id}.${key}.min`).toBe('number');
      expect(typeof control?.max, `${id}.${key}.max`).toBe('number');
    }), { numRuns: 6_000 });
  });

  it('font weights outside 100–900 are rejected and the CSS weight steps are accepted', () => {
    const outside = fc.oneof(
      fc.double({ max: 100, min: -100_000, noNaN: true }).filter((weight) => weight < 100),
      fc.double({ max: 100_000, min: 900, noNaN: true }).filter((weight) => weight > 900),
    );
    fc.assert(fc.property(outside, (fontWeight) => {
      expect(() => validateShaderEffectProps(FONT_WEIGHT_EFFECT, { fontWeight })).toThrow('outside its numeric range');
    }));
    fc.assert(fc.property(fc.integer({ max: 9, min: 1 }), (step) => {
      const fontWeight = step * 100;
      expect(validateShaderEffectProps(FONT_WEIGHT_EFFECT, { fontWeight })).toEqual({ fontWeight });
    }));
  });
});
