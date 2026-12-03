import { describe, expect, it } from 'vitest';

import { shaderEffectInputsChanged, type ShaderEffectProps, type ShaderEffectRenderInputs, type ShaderEffectValue } from '../shaderEffects';
import { fc } from './property';

const KEYS = ['center', 'colorA', 'fontWeight', 'intensity', 'lights', 'scale', 'shape', 'speed', 'stops', 'surface'] as const;

const { value: effectValueArb } = fc.letrec<{ value: ShaderEffectValue }>((tie) => ({
  value: fc.oneof(
    { depthSize: 'small', maxDepth: 3 },
    fc.constant(null),
    fc.boolean(),
    fc.double({ max: 1e5, min: -1e5, noNaN: true }),
    fc.string({ maxLength: 8 }),
    fc.array(tie('value'), { maxLength: 3 }),
    fc.dictionary(fc.constantFrom('x', 'y', 'color', 'position'), tie('value'), { maxKeys: 3 }),
  ),
}));

const effectPropsArb: fc.Arbitrary<ShaderEffectProps | undefined> = fc.option(
  fc.dictionary(fc.constantFrom(...KEYS), effectValueArb, { maxKeys: 6 }),
  { nil: undefined },
);

const hexArb = fc.constantFrom('#000000', '#FFFFFF', '#FF5A1F', '#101820', '#B3A6FF');
const frameStateArb = fc.constantFrom<unknown>(undefined, { phase: 0 }, { phase: 1 });

const inputsArb: fc.Arbitrary<ShaderEffectRenderInputs> = fc.record({
  active: fc.boolean(),
  captureTimeMs: fc.option(fc.integer({ max: 60_000, min: 0 }), { nil: null }),
  frameRate: fc.constantFrom(12, 24, 30, 60),
  frameState: frameStateArb,
  patternScale: fc.double({ max: 10, min: 0.1, noNaN: true }),
  paused: fc.boolean(),
  settings: fc.record({
    colorA: hexArb,
    colorB: hexArb,
    colorC: hexArb,
    effectProps: effectPropsArb,
    speed: fc.double({ max: 1.5, min: 0, noNaN: true }),
  }),
});

/** What a host render produces: new settings and effectProps objects holding the same values. */
function shallowClone(inputs: ShaderEffectRenderInputs, emptyForUndefined: boolean): ShaderEffectRenderInputs {
  const { effectProps } = inputs.settings;
  return {
    ...inputs,
    settings: {
      ...inputs.settings,
      effectProps: effectProps ? { ...effectProps } : emptyForUndefined ? {} : undefined,
    },
  };
}

type Change =
  | { field: 'active' | 'paused' }
  | { field: 'captureTimeMs' | 'frameRate' | 'patternScale' | 'speed'; value: number | null }
  | { field: 'colorA' | 'colorB' | 'colorC'; value: string }
  | { field: 'frameState' }
  | { field: 'effectProps'; key: (typeof KEYS)[number]; value: ShaderEffectValue | undefined };

const changeArb: fc.Arbitrary<Change> = fc.oneof(
  fc.record({ field: fc.constantFrom('active' as const, 'paused' as const) }),
  fc.record({ field: fc.constant('captureTimeMs' as const), value: fc.option(fc.integer({ max: 60_000, min: 0 }), { nil: null }) }),
  fc.record({ field: fc.constantFrom('frameRate' as const, 'patternScale' as const, 'speed' as const), value: fc.double({ max: 60, min: 0, noNaN: true }) }),
  fc.record({ field: fc.constantFrom('colorA' as const, 'colorB' as const, 'colorC' as const), value: hexArb }),
  fc.record({ field: fc.constant('frameState' as const) }),
  // Set a key to a new value, or remove it (undefined).
  fc.record({ field: fc.constant('effectProps' as const), key: fc.constantFrom(...KEYS), value: fc.option(effectValueArb, { nil: undefined }) }),
);

/** Applies one change; returns null when the change would not alter the value. */
function applyChange(inputs: ShaderEffectRenderInputs, change: Change): ShaderEffectRenderInputs | null {
  const next = shallowClone(inputs, false);
  switch (change.field) {
    case 'active':
    case 'paused':
      return { ...next, [change.field]: !inputs[change.field] };
    case 'frameState':
      return { ...next, frameState: { phase: 2 } };
    case 'captureTimeMs':
    case 'frameRate':
    case 'patternScale':
      if (change.value === (inputs[change.field] as unknown)) return null;
      return { ...next, [change.field]: change.value };
    case 'speed':
    case 'colorA':
    case 'colorB':
    case 'colorC':
      if (change.value === inputs.settings[change.field]) return null;
      return { ...next, settings: { ...next.settings, [change.field]: change.value } };
    case 'effectProps': {
      const current = inputs.settings.effectProps ?? {};
      const has = Object.hasOwn(current, change.key);
      if (change.value === undefined ? !has : has && current[change.key] === change.value) return null;
      const effectProps: ShaderEffectProps = { ...current };
      if (change.value === undefined) delete effectProps[change.key];
      else effectProps[change.key] = change.value;
      return { ...next, settings: { ...next.settings, effectProps } };
    }
  }
}

describe('bug ad12384-a: a native surface redraws only when a render input changes by value', () => {
  it('a host re-render with fresh settings and effectProps objects is not a change', () => {
    fc.assert(fc.property(inputsArb, fc.boolean(), (inputs, emptyForUndefined) => {
      expect(shaderEffectInputsChanged(inputs, shallowClone(inputs, emptyForUndefined))).toBe(false);
      expect(shaderEffectInputsChanged(shallowClone(inputs, emptyForUndefined), inputs)).toBe(false);
    }));
  });

  it('changing any one render input, or one effectProps key, is a change', () => {
    fc.assert(fc.property(inputsArb, changeArb, (inputs, change) => {
      const next = applyChange(inputs, change);
      fc.pre(next !== null);
      expect(shaderEffectInputsChanged(inputs, next)).toBe(true);
      expect(shaderEffectInputsChanged(next, inputs)).toBe(true);
    }));
  });
});
