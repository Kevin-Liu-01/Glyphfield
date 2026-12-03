// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';

import { normalizeHex } from '../color';
import {
  compositeFinishedLayer,
  DEFAULT_MATERIAL_FINISH,
  finishColor,
  MATERIAL_FINISH_PRESETS,
  normalizeMaterialFinish,
  type MaterialFinishSettings,
} from '../materialFinish';
import { fc } from './property';

type NumericKey = { [K in keyof MaterialFinishSettings]: MaterialFinishSettings[K] extends number ? K : never }[keyof MaterialFinishSettings];

const RANGES: Record<NumericKey, readonly [number, number]> = {
  borderOpacity: [0, 100],
  borderWidth: [0, 16],
  glassBlur: [0, 80],
  glassHighlight: [0, 100],
  glassOpacity: [0, 100],
  glassPadding: [0, 120],
  glassRadius: [0, 120],
  glassRefraction: [0, 30],
  reflectionBlur: [0, 32],
  reflectionGap: [0, 120],
  reflectionLength: [10, 150],
  reflectionOpacity: [0, 100],
  shadowBlur: [0, 100],
  shadowOffsetX: [-80, 80],
  shadowOffsetY: [-80, 80],
  shadowOpacity: [0, 100],
};
const COLOR_KEYS = ['borderColor', 'glassTint', 'shadowColor'] as const;
const BOOLEAN_KEYS = ['borderEnabled', 'glassEnabled', 'reflectionEnabled', 'shadowEnabled'] as const;
const PRESET_IDS = new Set<string>([...MATERIAL_FINISH_PRESETS.map(({ id }) => id), 'custom']);

function isHex(value: string): boolean {
  try {
    normalizeHex(value);
    return true;
  } catch {
    return false;
  }
}

const HEX_DIGITS = [...'0123456789abcdefABCDEF'];
const hexDigitsArb = (length: number) => fc.array(fc.constantFrom(...HEX_DIGITS), { maxLength: length, minLength: length }).map((digits) => digits.join(''));

/** Strings that are, nearly are, or are not hex colours. */
const colorStringArb = fc.oneof(
  fc.tuple(fc.constantFrom('', '#', ' #', '#'), fc.oneof(hexDigitsArb(3), hexDigitsArb(6)), fc.constantFrom('', ' ')).map((parts) => parts.join('')),
  fc.tuple(fc.constantFrom('', '#'), fc.oneof(hexDigitsArb(1), hexDigitsArb(2), hexDigitsArb(4), hexDigitsArb(5), hexDigitsArb(8)), fc.constantFrom('', 'z', 'zz', 'xyz', ' g')).map((parts) => parts.join('')),
  fc.string({ maxLength: 9 }),
);

const junkArb = fc.oneof(
  fc.constantFrom<unknown>(null, undefined, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '', 'yes', 'removed-preset', true, false, {}, []),
  fc.double(),
  fc.integer({ max: 1_000, min: -1_000 }),
  colorStringArb,
);

const finishFieldArbs = Object.fromEntries([
  ...Object.entries(RANGES).map(([key, [min, max]]) => [key, fc.oneof(fc.double({ max, min, noNaN: true }), junkArb)]),
  ...COLOR_KEYS.map((key) => [key, fc.oneof(colorStringArb, junkArb)]),
  ...BOOLEAN_KEYS.map((key) => [key, fc.oneof(fc.boolean(), junkArb)]),
  ['presetId', fc.oneof(fc.constantFrom(...PRESET_IDS), junkArb)],
]) as Record<keyof MaterialFinishSettings, fc.Arbitrary<unknown>>;

const persistedFinishArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.record(finishFieldArbs, { requiredKeys: [] }),
  junkArb,
);

describe('bug 85cd773-a: persisted finishes normalize to renderable settings', () => {
  it('any persisted value becomes a complete, bounded finish that keeps valid fields', () => {
    fc.assert(fc.property(persistedFinishArb, (persisted) => {
      const finish = normalizeMaterialFinish(persisted);
      expect(Object.keys(finish).sort()).toEqual(Object.keys(DEFAULT_MATERIAL_FINISH).sort());
      const source = (persisted && typeof persisted === 'object' ? persisted : {}) as Record<string, unknown>;

      for (const [key, [min, max]] of Object.entries(RANGES) as [NumericKey, readonly [number, number]][]) {
        const value = finish[key];
        expect(Number.isFinite(value), key).toBe(true);
        expect(value >= min && value <= max, `${key} = ${value}`).toBe(true);
        const input = source[key];
        // Compared with ===, so a stored -0 may come back as 0.
        if (typeof input === 'number' && input >= min && input <= max) expect(value === input, `${key}: ${input} -> ${value}`).toBe(true);
      }
      for (const key of COLOR_KEYS) {
        expect(typeof finish[key] === 'string' && isHex(finish[key]) && normalizeHex(finish[key]) === finish[key], key).toBe(true);
        const input = source[key];
        if (typeof input === 'string' && isHex(input)) expect(finish[key], key).toBe(normalizeHex(input));
      }
      for (const key of BOOLEAN_KEYS) {
        expect(typeof finish[key], key).toBe('boolean');
        const input = source[key];
        if (typeof input === 'boolean') expect(finish[key], key).toBe(input);
      }
      expect(PRESET_IDS.has(finish.presetId)).toBe(true);
    }));
  });
});

describe('bug 85cd773-b: finish colours are always valid rgba()', () => {
  it('every string gives integer channels, and only a hex colour gives non-black ones', () => {
    const opacityArb = fc.double({ max: 10, min: -10, noNaN: true });
    fc.assert(fc.property(colorStringArb, opacityArb, (color, opacity) => {
      const match = /^rgba\((\d+), (\d+), (\d+), ([^)]+)\)$/.exec(finishColor(color, opacity));
      expect(match).not.toBeNull();
      const channels = match!.slice(1, 4).map(Number);
      channels.forEach((channel) => expect(Number.isInteger(channel) && channel >= 0 && channel <= 255).toBe(true));
      expect(Number(match![4])).toBe(Math.max(0, Math.min(1, opacity)));
      const expected = isHex(color)
        ? [1, 3, 5].map((offset) => Number.parseInt(normalizeHex(color).slice(offset, offset + 2), 16))
        : [0, 0, 0];
      expect(channels).toEqual(expected);
    }));
  });
});

/** A 2D context that records every drawImage source. */
function recordingContext() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 48;
  const drawn: unknown[] = [];
  const noop = () => undefined;
  const context = {
    beginPath: noop,
    canvas,
    clip: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    drawImage: (image: unknown) => { drawn.push(image); },
    fill: noop,
    fillRect: noop,
    filter: 'none',
    globalAlpha: 1,
    restore: noop,
    roundRect: noop,
    save: noop,
    scale: noop,
    stroke: noop,
    translate: noop,
  } as unknown as CanvasRenderingContext2D;
  return { canvas, context, drawn };
}

describe('bug 85cd773-c: a glass finish without a backdrop never refracts its own canvas', () => {
  it('compositing a glass finish never draws the target canvas onto itself', () => {
    const glassFinishArb = fc.record(finishFieldArbs, { requiredKeys: [] }).map((finish) => ({ ...finish, glassEnabled: true }));
    const boundsArb = fc.record({
      height: fc.integer({ max: 48, min: 1 }),
      width: fc.integer({ max: 64, min: 1 }),
      x: fc.integer({ max: 32, min: -16 }),
      y: fc.integer({ max: 24, min: -16 }),
    });
    fc.assert(fc.property(glassFinishArb, boundsArb, fc.double({ max: 1, min: 0, noNaN: true }), (finish, bounds, alpha) => {
      const { canvas, context, drawn } = recordingContext();
      const layer = document.createElement('canvas');
      layer.width = 64;
      layer.height = 48;
      compositeFinishedLayer(context, layer, bounds, finish, alpha);
      expect(drawn.length).toBeGreaterThan(0);
      drawn.forEach((image) => expect(image).not.toBe(canvas));
    }), { numRuns: 50 });
  });
});
