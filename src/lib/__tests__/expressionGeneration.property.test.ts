import { describe, expect, it } from 'vitest';

import { dataUrlAspect } from '../expressionGeneration';
import { fc } from './property';

// Invariant EX-11 in invariants/INVARIANTS.md.

const numberText = fc.oneof(fc.stringMatching(/^[\d.]{1,6}$/), fc.double({ max: 1e6, min: 0, noNaN: true }).map(String), fc.constant('9'.repeat(400)));

describe('INV EX-11: a partner logo aspect is finite and positive, or null', () => {
  it('reads any viewBox or width and height without returning NaN, 0 or Infinity', () => {
    fc.assert(fc.property(numberText, numberText, fc.boolean(), (first, second, useViewBox) => {
      const svg = useViewBox
        ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${first} ${second}"></svg>`
        : `<svg xmlns="http://www.w3.org/2000/svg" width="${first}" height="${second}"></svg>`;
      const aspect = dataUrlAspect(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
      if (aspect !== null) expect(Number.isFinite(aspect) && aspect > 0).toBe(true);
    }));
  });
});
