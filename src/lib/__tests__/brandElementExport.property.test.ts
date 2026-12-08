import { describe, expect, it } from 'vitest';

import { elementDeliverableScale } from '../brandElementExport';
import { fc } from './property';

const timesArb = fc.constantFrom('×', 'x');
const gapArb = fc.constantFrom('', ' ', '  ');
const pxSuffixArb = fc.constantFrom('', 'px', ' px');

function catalogSize(width: number, height: number, [before, times, after, suffix, pad]: [string, string, string, string, string]): string {
  return `${pad}${width}${before}${times}${after}${height}${suffix}${pad}`;
}

const spellingArb = fc.tuple(gapArb, timesArb, gapArb, pxSuffixArb, fc.constantFrom('', ' '));

/** An artboard and a larger catalog pixel size with the same proportions (within 0.01). */
const sameShapeLargerArb = fc
  .record({ height: fc.integer({ max: 2_000, min: 40 }), targetWidth: fc.integer({ max: 8_000, min: 41 }), width: fc.integer({ max: 2_000, min: 40 }) })
  .filter(({ targetWidth, width }) => targetWidth > width)
  .map(({ height, targetWidth, width }) => ({ height, targetHeight: Math.max(1, Math.round(targetWidth * height / width)), targetWidth, width }))
  .filter(({ height, targetHeight, targetWidth, width }) => Math.abs(targetWidth / targetHeight - width / height) < 0.01);

describe('bug ccb3472: a catalog pixel size with the artboard proportions is the exported size', () => {
  it('scales the artboard so the PNG width rounds to the catalog width', () => {
    fc.assert(fc.property(sameShapeLargerArb, spellingArb, ({ height, targetHeight, targetWidth, width }, spelling) => {
      const scale = elementDeliverableScale(catalogSize(targetWidth, targetHeight, spelling), width, height);
      expect(scale).toBe(targetWidth / width);
      expect(Math.round(width * scale)).toBe(targetWidth);
    }));
  });

  it('keeps the artboard size for print units, free-form sizes, smaller targets and other shapes', () => {
    const artboardArb = fc.record({ height: fc.integer({ max: 2_000, min: 1 }), width: fc.integer({ max: 2_000, min: 1 }) });
    const printArb = fc
      .tuple(fc.integer({ max: 9_999, min: 1 }), fc.integer({ max: 9_999, min: 1 }), fc.constantFrom('mm', 'in', 'ft', 'cm', 'pt'), gapArb)
      .map(([w, h, unit, gap]) => `${w} × ${h}${gap}${unit}`);
    const freeFormArb = fc.constantFrom('Responsive', '16:9', '16:9 / large format', '640 px / responsive', '240 px / responsive',
      'A4 / US Letter', 'A5', '420 × auto', '16 to 512 px', '80 columns', 'Multi-format', '3 to 6 cards', '');
    const notLargerArb = artboardArb.chain(({ height, width }) => fc.record({
      dimensions: fc.integer({ max: width, min: 1 }).map((target) => `${target} × ${Math.max(1, Math.round(target * height / width))}`),
      height: fc.constant(height),
      width: fc.constant(width),
    }));
    const otherShapeArb = fc
      .record({ height: fc.integer({ max: 2_000, min: 1 }), targetHeight: fc.integer({ max: 9_000, min: 1 }), targetWidth: fc.integer({ max: 9_000, min: 1 }), width: fc.integer({ max: 2_000, min: 1 }) })
      .filter(({ height, targetHeight, targetWidth, width }) => Math.abs(targetWidth / targetHeight - width / height) >= 0.01)
      .map(({ height, targetHeight, targetWidth, width }) => ({ dimensions: `${targetWidth} × ${targetHeight}`, height, width }));
    const caseArb = fc.oneof(
      fc.record({ dimensions: fc.oneof(printArb, freeFormArb, fc.constant(undefined)), height: fc.integer({ max: 2_000, min: 1 }), width: fc.integer({ max: 2_000, min: 1 }) }),
      notLargerArb,
      otherShapeArb,
    );
    fc.assert(fc.property(caseArb, ({ dimensions, height, width }) => {
      expect(elementDeliverableScale(dimensions, width, height)).toBe(1);
    }));
  });
});
