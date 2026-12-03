import { describe, expect, it } from 'vitest';

import { buildImageSvgFilter, buildLogoSvgFilter, type LogoAppearanceSettings } from '../logoAppearance';
import { fc } from './property';

type Primitive = { attributes: Record<string, string>; tag: string };

/** The filter's primitives in order, with their attributes; feFunc children are skipped. */
function primitives(filter: string): Primitive[] {
  return [...filter.matchAll(/<(fe[A-Za-z]+)\b([^>]*?)\/?>/g)]
    .filter(([, tag]) => !tag.startsWith('feFunc'))
    .map(([, tag, attributes]) => ({
      attributes: Object.fromEntries([...attributes.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value])),
      tag,
    }));
}

/**
 * What a named result paints, as a list of sources: `SourceGraphic`, `SourceAlpha`
 * or `flood:<result>`. A primitive passes its `in` through, except that a flood
 * paints its colour, `in`/`out` composites keep the colour of `in`, and a drop
 * shadow paints its input on top of the shadow it casts.
 */
function paints(name: string, byResult: Map<string, Primitive>): string[] {
  if (name === 'SourceGraphic' || name === 'SourceAlpha') return [name];
  const primitive = byResult.get(name);
  if (!primitive) throw new Error(`No primitive produces ${name}`);
  const input = primitive.attributes.in;
  switch (primitive.tag) {
    case 'feFlood': return [`flood:${name}`];
    case 'feTurbulence': return ['noise'];
    case 'feDropShadow': return [...paints(input!, byResult), `flood:${name}`];
    case 'feComposite':
      return primitive.attributes.operator === 'in' || primitive.attributes.operator === 'out'
        ? paints(input!, byResult)
        : [...paints(input!, byResult), ...paints(primitive.attributes.in2!, byResult)];
    default: return paints(input!, byResult);
  }
}

function analyse(filter: string) {
  const all = primitives(filter);
  const byResult = new Map(all.filter(({ attributes }) => attributes.result).map((primitive) => [primitive.attributes.result!, primitive]));
  const merged = all.filter(({ tag }) => tag === 'feMergeNode').map(({ attributes }) => attributes.in!);
  return { all, byResult, merged, painted: merged.flatMap((name) => paints(name, byResult)) };
}

/** The shadow is a blurred, offset alpha filled with the shadow colour: blur → offset → flood → composite in. */
function expectShadowChain(byResult: Map<string, Primitive>, shadowInput: string) {
  const shadow = byResult.get('shadow');
  expect(shadow?.tag).toBe('feComposite');
  expect(shadow?.attributes.operator).toBe('in');
  expect(byResult.get(shadow!.attributes.in!)?.tag).toBe('feFlood');
  const offset = byResult.get(shadow!.attributes.in2!);
  expect(offset?.tag).toBe('feOffset');
  const blur = byResult.get(offset!.attributes.in!);
  expect(blur?.tag).toBe('feGaussianBlur');
  expect(blur?.attributes.in).toBe(shadowInput);
}

const hexArb = fc.constantFrom('#000000', '#FFFFFF', '#101820', '#FF5A1F', '#B3A6FF');
const shadowedSettingsArb: fc.Arbitrary<LogoAppearanceSettings> = fc.record({
  borderColor: hexArb,
  borderEnabled: fc.boolean(),
  borderOpacity: fc.integer({ max: 100, min: 0 }),
  borderWidth: fc.oneof(fc.constant(0), fc.double({ max: 8, min: 0.1, noNaN: true })),
  ditherAmount: fc.integer({ max: 100, min: 0 }),
  ditherAngle: fc.integer({ max: 180, min: -180 }),
  ditherEnabled: fc.boolean(),
  ditherScale: fc.integer({ max: 24, min: 0 }),
  invert: fc.boolean(),
  shadowBlur: fc.integer({ max: 64, min: 0 }),
  shadowColor: hexArb,
  shadowEnabled: fc.constant(true),
  shadowOffsetX: fc.integer({ max: 40, min: -40 }),
  shadowOffsetY: fc.integer({ max: 40, min: -40 }),
  shadowOpacity: fc.integer({ max: 100, min: 0 }),
});

describe('bug e49b087-a: a logo or image shadow paints only the shadow, never a second copy of the mark', () => {
  it('logo filters paint the coloured mark at most once and never a SourceAlpha silhouette', () => {
    fc.assert(fc.property(shadowedSettingsArb, hexArb, fc.boolean(), (settings, color, showSource) => {
      const filter = buildLogoSvgFilter(settings, color, 'logo', showSource);
      expect(filter).not.toContain('<feDropShadow');
      const { byResult, merged, painted } = analyse(filter);
      // The mark is the logo colour flood clipped to the source alpha.
      const markPaints = painted.filter((source) => source === 'flood:logo-color');
      expect(markPaints).toHaveLength(showSource ? 1 : 0);
      expect(painted).not.toContain('SourceAlpha');
      expect(merged.filter((name) => name === 'shadow')).toHaveLength(1);
      const markResult = settings.ditherEnabled && settings.ditherAmount > 0 ? 'dithered' : settings.invert ? 'inverted' : 'colored';
      expectShadowChain(byResult, showSource ? markResult : 'SourceAlpha');
    }));
  });

  it('image filters paint the source image at most once', () => {
    fc.assert(fc.property(shadowedSettingsArb, (settings) => {
      const filter = buildImageSvgFilter(settings, 'image');
      expect(filter).not.toContain('<feDropShadow');
      const { byResult, merged, painted } = analyse(filter);
      expect(painted.filter((source) => source === 'SourceGraphic')).toHaveLength(1);
      expect(painted).not.toContain('SourceAlpha');
      expect(merged.filter((name) => name === 'shadow')).toHaveLength(1);
      const imageResult = settings.ditherEnabled && settings.ditherAmount > 0 ? 'dithered' : settings.invert ? 'inverted' : 'SourceGraphic';
      expectShadowChain(byResult, imageResult);
    }));
  });
});
