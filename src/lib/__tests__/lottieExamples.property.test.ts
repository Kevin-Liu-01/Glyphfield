import { describe, expect, it } from 'vitest';

import { customizeLottieDocument, type LottieDocument } from '../lottieExamples';
import { fc } from './property';

type LottieRecord = Record<string, unknown>;

const hexArb = fc.integer({ max: 0xffffff, min: 0 }).map((value) => `#${value.toString(16).padStart(6, '0').toUpperCase()}`);
const colorArb = fc.tuple(fc.double({ max: 1, min: 0, noNaN: true }), fc.double({ max: 1, min: 0, noNaN: true }), fc.double({ max: 1, min: 0, noNaN: true }))
  .map(([red, green, blue]) => [red, green, blue, 1]);
const geometryValueArb = fc.oneof(fc.integer({ max: 64, min: 0 }), fc.double({ max: 64, min: 0, noNaN: true }));
const paintNameArb = fc.option(fc.constantFrom('Palette 1', 'Palette 2 Stroke', 'Outline weight=1.5', 'Palette 3 weight=2', 'Imported stroke'), { nil: undefined });

const strokeArb = fc.record({
  c: colorArb.map((k) => ({ a: 0, k })),
  nm: paintNameArb,
  ty: fc.constant('st'),
  w: geometryValueArb.map((k) => ({ a: 0, k })),
}, { requiredKeys: ['c', 'ty', 'w'] });

const fillArb = fc.record({
  c: colorArb.map((k) => ({ a: 0, k })),
  nm: paintNameArb,
  ty: fc.constant('fl'),
}, { requiredKeys: ['c', 'ty'] });

const rectangleArb = fc.record({
  p: fc.constant({ a: 0, k: [0, 0] }),
  r: geometryValueArb.map((k) => ({ a: 0, k })),
  s: fc.option(fc.tuple(geometryValueArb, geometryValueArb).map((k) => ({ a: 0, k })), { nil: undefined }),
  ty: fc.constant('rc'),
}, { requiredKeys: ['p', 'r', 'ty'] });

/** Shape groups nest; strokes and rectangles can sit at any depth. */
const { group: groupArb } = fc.letrec<{ group: LottieRecord; item: LottieRecord }>((tie) => ({
  group: fc.record({
    it: fc.array(tie('item'), { maxLength: 5 }),
    nm: fc.constantFrom('Group', 'Card', 'Palette 1 Group'),
    ty: fc.constant('gr'),
  }),
  item: fc.oneof({ depthSize: 'small', withCrossShrink: true }, strokeArb, fillArb, rectangleArb, tie('group')),
}));

const documentArb: fc.Arbitrary<LottieDocument> = fc.array(fc.array(groupArb, { maxLength: 3, minLength: 1 }), { maxLength: 3, minLength: 1 })
  .map((layers) => ({
    fr: 30,
    layers: layers.map((shapes, index) => ({ ind: index + 1, nm: `Layer ${index + 1}`, shapes, ty: 4 })),
    op: 90,
  }));

function collectRecords(value: unknown): LottieRecord[] {
  if (Array.isArray(value)) return value.flatMap(collectRecords);
  if (!value || typeof value !== 'object') return [];
  const record = value as LottieRecord;
  return [record, ...Object.values(record).flatMap(collectRecords)];
}

/** Every stroke width and rectangle radius in document order. */
function geometry(document: LottieDocument): Array<[string, unknown]> {
  return collectRecords(document).flatMap((record): Array<[string, unknown]> => {
    if (record.ty === 'st') return [['w', (record.w as LottieRecord).k]];
    if (record.ty === 'rc') return [['r', (record.r as LottieRecord).k]];
    return [];
  });
}

describe('bug 110be86-d: untouched geometry sliders keep a file\'s authored stroke widths and radii', () => {
  it('with no stroke width or corner radius, every static w.k and r.k is unchanged, whatever the colours', () => {
    fc.assert(fc.property(
      documentArb,
      fc.array(hexArb, { maxLength: 4 }),
      fc.option(fc.boolean(), { nil: undefined }),
      fc.option(fc.constantFrom('Inter', 'Brand Sans'), { nil: undefined }),
      (document, colors, recolorUnnamed, fontFamily) => {
        const authored = geometry(document);
        const customized = customizeLottieDocument(document, { colors, cornerRadius: undefined, fontFamily, recolorUnnamed, strokeWidth: undefined });
        expect(geometry(customized)).toEqual(authored);
      },
    ));
  });
});
