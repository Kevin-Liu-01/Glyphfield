import { describe, expect, it } from 'vitest';

import {
  fitImageLayerToCanvas,
  imageCropAfterDrag,
  imageCropRenderedBounds,
  imageCropSourceBounds,
  normalizeImageCropSettings,
  previewContainedImageBounds,
} from '../imagePlacement';
import { near } from './arbitraries/geometry';
import { fc } from './property';

// Invariants IP-01 to IP-05 in invariants/INVARIANTS.md.

const dimension = fc.double({ max: 6_000, min: 1, noNaN: true });
const cropArb = fc.record({
  enabled: fc.constant(true),
  focalPointX: fc.double({ max: 1, min: 0, noNaN: true }),
  focalPointY: fc.double({ max: 1, min: 0, noNaN: true }),
  zoom: fc.double({ max: 4, min: 1, noNaN: true }),
});
const scene = fc.record({ boxHeight: dimension, boxWidth: dimension, crop: cropArb, imageHeight: dimension, imageWidth: dimension });

describe('INV IP-01: the crop rectangle', () => {
  it('lies inside the image and has the box aspect', () => {
    fc.assert(fc.property(scene, (input) => {
      const source = imageCropSourceBounds(input);
      const slack = 1e-9 * Math.max(input.imageWidth, input.imageHeight);
      expect(source.x >= -slack && source.y >= -slack).toBe(true);
      expect(source.x + source.width <= input.imageWidth + slack).toBe(true);
      expect(source.y + source.height <= input.imageHeight + slack).toBe(true);
      expect(near(source.width / source.height, input.boxWidth / input.boxHeight, 1, 1e-9)).toBe(true);
    }));
  });
});

describe('INV IP-02: rendered bounds invert the crop', () => {
  it('maps the crop rectangle onto the box', () => {
    fc.assert(fc.property(scene, (input) => {
      const source = imageCropSourceBounds(input);
      const rendered = imageCropRenderedBounds(input);
      const scaleX = rendered.width / input.imageWidth;
      const scaleY = rendered.height / input.imageHeight;
      const reach = Math.max(rendered.width, rendered.height, input.boxWidth, input.boxHeight);
      expect(near(rendered.left + source.x * scaleX, 0, reach, 1e-9)).toBe(true);
      expect(near(rendered.left + (source.x + source.width) * scaleX, input.boxWidth, reach, 1e-9)).toBe(true);
      expect(near(rendered.top + (source.y + source.height) * scaleY, input.boxHeight, reach, 1e-9)).toBe(true);
    }));
  });
});

describe('INV IP-03: crop drags', () => {
  it('keeps focal points in range and undoes a drag with the reverse drag when nothing clamps', () => {
    const delta = fc.double({ max: 40, min: -40, noNaN: true });
    fc.assert(fc.property(scene, delta, delta, (input, deltaX, deltaY) => {
      const moved = imageCropAfterDrag({ ...input, deltaX, deltaY });
      for (const value of [moved.focalPointX, moved.focalPointY]) expect(value >= 0 && value <= 1).toBe(true);
      const rendered = imageCropRenderedBounds(input);
      const overflowX = rendered.width - input.boxWidth;
      const overflowY = rendered.height - input.boxHeight;
      const clampedX = moved.focalPointX === 0 || moved.focalPointX === 1;
      const clampedY = moved.focalPointY === 0 || moved.focalPointY === 1;
      if (overflowX < 1 || overflowY < 1 || clampedX || clampedY) return;
      const back = imageCropAfterDrag({ ...input, crop: moved, deltaX: -deltaX, deltaY: -deltaY });
      expect(near(back.focalPointX, input.crop.focalPointX, 1, 1e-9)).toBe(true);
      expect(near(back.focalPointY, input.crop.focalPointY, 1, 1e-9)).toBe(true);
    }));
  });

  // Open counterexample, listed for Kevin: an overflow of 4e-16 from rounding counts as overflow.
  it.fails('ignores a rounding-sized overflow', () => {
    const crop = { enabled: true, focalPointX: 0.5, focalPointY: 0.5, zoom: 1 };
    const moved = imageCropAfterDrag({ boxHeight: 10, boxWidth: 3, crop, deltaX: 1, deltaY: 1, imageHeight: 11, imageWidth: 3.3000000000000003 });
    expect(moved.focalPointX).toBe(0.5);
  });
});

describe('INV IP-04: crop settings normalize idempotently', () => {
  it('returns in-range settings and is a fixed point', () => {
    const loose = fc.record({ enabled: fc.anything(), focalPointX: fc.double(), focalPointY: fc.double(), zoom: fc.double() }, { requiredKeys: [] });
    fc.assert(fc.property(loose, (value) => {
      const crop = normalizeImageCropSettings(value as never);
      expect(crop.focalPointX >= 0 && crop.focalPointX <= 1 && crop.focalPointY >= 0 && crop.focalPointY <= 1).toBe(true);
      expect(crop.zoom >= 1 && crop.zoom <= 4).toBe(true);
      expect(normalizeImageCropSettings(crop)).toEqual(crop);
    }));
  });
});

describe('INV IP-05: fit to canvas', () => {
  it('keeps the image aspect and fills 62% of the canvas on one axis', () => {
    fc.assert(fc.property(dimension, dimension, dimension, dimension, dimension, dimension, (imageWidth, imageHeight, canvasWidth, canvasHeight, baseWidth, baseHeight) => {
      const placement = fitImageLayerToCanvas({ baseHeight, baseWidth, canvasHeight, canvasWidth, imageHeight, imageWidth });
      const width = placement.widthScale * baseWidth;
      const height = placement.heightScale * baseHeight;
      expect(near(width / height, imageWidth / imageHeight, 1, 1e-9)).toBe(true);
      expect(width <= canvasWidth * 0.62 * (1 + 1e-12) && height <= canvasHeight * 0.62 * (1 + 1e-12)).toBe(true);
      expect(near(width, canvasWidth * 0.62, canvasWidth, 1e-9) || near(height, canvasHeight * 0.62, canvasHeight, 1e-9)).toBe(true);
    }));
  });
});

// Lane C: fixed bugs as properties (bug-properties/RESULTS.md).

const sizeArb = fc.oneof(
  fc.integer({ max: 8_000, min: 1 }),
  fc.double({ max: 8_000, min: 0.01, noDefaultInfinity: true, noNaN: true }),
);

function closeTo(actual: number, expected: number) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(expected)));
}

describe('bug 8de1f0a-a: export contains image layers like the preview instead of stretching them', () => {
  it('keeps the image aspect ratio, fits the box touching one pair of edges, and centers it', () => {
    fc.assert(fc.property(sizeArb, sizeArb, sizeArb, sizeArb, (boxWidth, boxHeight, imageWidth, imageHeight) => {
      const bounds = previewContainedImageBounds({ boxHeight, boxWidth, imageHeight, imageWidth });
      closeTo(bounds.width / bounds.height, imageWidth / imageHeight);
      expect(bounds.width).toBeLessThanOrEqual(boxWidth * (1 + 1e-12));
      expect(bounds.height).toBeLessThanOrEqual(boxHeight * (1 + 1e-12));
      closeTo(Math.max(bounds.width / boxWidth, bounds.height / boxHeight), 1);
      closeTo(bounds.x, (boxWidth - bounds.width) / 2);
      closeTo(bounds.y, (boxHeight - bounds.height) / 2);
      expect(bounds).toMatchObject({ boxHeight, boxWidth, viewportSize: Math.min(boxWidth, boxHeight) });
    }));
  });

  it('treats a non-positive or non-finite size as 1', () => {
    const badArb = fc.constantFrom(0, -1, -250.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
    const maybeBad = fc.oneof(sizeArb, badArb);
    fc.assert(fc.property(maybeBad, maybeBad, maybeBad, maybeBad, (boxWidth, boxHeight, imageWidth, imageHeight) => {
      const safe = (value: number) => (Number.isFinite(value) && value > 0 ? value : 1);
      expect(previewContainedImageBounds({ boxHeight, boxWidth, imageHeight, imageWidth })).toEqual(previewContainedImageBounds({
        boxHeight: safe(boxHeight),
        boxWidth: safe(boxWidth),
        imageHeight: safe(imageHeight),
        imageWidth: safe(imageWidth),
      }));
    }));
  });
});
