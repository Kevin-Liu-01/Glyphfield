import { fc } from '../property';

const hexDigit = fc.constantFrom(...'0123456789abcdefABCDEF'.split(''));

/** A normalized `#RRGGBB` color. */
export const hexColorArb = fc.integer({ max: 0xFFFFFF, min: 0 }).map((n) => `#${n.toString(16).padStart(6, '0').toUpperCase()}`);

/** Hex as people type it: 3 or 6 digits, either case, with or without `#`, padded with spaces. */
export const typedHexArb = fc.record({
  digits: fc.oneof(fc.array(hexDigit, { maxLength: 3, minLength: 3 }), fc.array(hexDigit, { maxLength: 6, minLength: 6 })),
  hash: fc.boolean(),
  pad: fc.constantFrom('', ' ', '\t', '  '),
}).map(({ digits, hash, pad }) => `${pad}${hash ? '#' : ''}${digits.join('')}${pad}`);

export const oklchArb = fc.record({
  chroma: fc.double({ max: 0.5, min: 0, noNaN: true }),
  hue: fc.double({ max: 360, min: 0, noNaN: true }),
  lightness: fc.double({ max: 1, min: 0, noNaN: true }),
});

/** Every `stride`-th 24-bit color, or all of them when INVARIANT_EXHAUSTIVE=1 (about 8 minutes). */
export function* hexColors(stride: number): Generator<string> {
  const step = process.env.INVARIANT_EXHAUSTIVE === '1' ? 1 : stride;
  for (let n = 0; n <= 0xFFFFFF; n += step) yield `#${n.toString(16).padStart(6, '0').toUpperCase()}`;
}
