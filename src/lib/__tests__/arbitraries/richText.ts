import type { InlineTextStyle, TextStyleRun } from '../../richText';
import { fc } from '../property';

/** A style the validator accepts; font role and font id never appear together. */
export const inlineStyleArb: fc.Arbitrary<InlineTextStyle> = fc.record({
  color: fc.constantFrom('#FF0000', '#00FF00', '#0000FF', 'rgb(1, 2, 3)'),
  font: fc.oneof(fc.constant({}), fc.record({ fontRole: fc.constantFrom('Display' as const, 'Body' as const, 'Accent' as const, 'Code' as const) }), fc.record({ fontId: fc.constantFrom('font-a', 'font-b') })),
  fontSize: fc.integer({ max: 200, min: 1 }),
  fontStyle: fc.constantFrom('normal' as const, 'italic' as const),
  strikethrough: fc.boolean(),
  tracking: fc.integer({ max: 100, min: -10 }),
  underline: fc.boolean(),
  weight: fc.integer({ max: 900, min: 100 }),
}, { requiredKeys: [] }).map(({ font, ...style }) => ({ ...style, ...font }));

export const nonEmptyStyleArb = inlineStyleArb.filter((style) => Object.keys(style).length > 0);

/** Text with valid runs: sorted, non-overlapping, non-empty, integer and inside the text. */
export const textWithRunsArb: fc.Arbitrary<{ runs: TextStyleRun[]; value: string }> = fc
  .string({ maxLength: 24 })
  .chain((value) => fc.tuple(
    fc.constant(value),
    fc.uniqueArray(fc.integer({ max: value.length, min: 0 }), { maxLength: 6 }),
  ))
  .chain(([value, cuts]) => {
    const points = [...new Set([0, ...cuts, value.length])].sort((a, b) => a - b);
    const segments = points.slice(0, -1).map((start, index) => ({ end: points[index + 1]!, start }));
    return fc.tuple(fc.constant(value), fc.tuple(...segments.map((segment) => fc.option(nonEmptyStyleArb.map((style) => ({ ...segment, style })), { nil: undefined }))));
  })
  .map(([value, runs]) => ({ runs: runs.filter((run): run is TextStyleRun => Boolean(run)), value }));

/** A selection inside the text, start ≤ end. */
export function rangeArb(length: number) {
  return fc.tuple(fc.integer({ max: length, min: 0 }), fc.integer({ max: length, min: 0 }))
    .map(([a, b]) => ({ end: Math.max(a, b), start: Math.min(a, b) }));
}
