import { describe, expect, it } from 'vitest';

import { canvasLayerBounds } from '../canvasInteraction';
import { designLayerGeometry } from '../designWorkspace';
import { resolveUiCaptureRequest, uiCaptureArtboardSnapshot, uiCaptureBox, UI_CAPTURE_LIMITS } from '../uiCapture';
import { near } from './arbitraries/geometry';
import { fc } from './property';

// Invariants UC-01 to UC-04 in invariants/INVARIANTS.md.

const SEQUENCE = { durationMs: 6000, sequenceOffset: 0 } as never;
const BRAND = ['#070707', '#2F5CE0', '#F4F4F4'] as const;
const imageArb = fc.record({ height: fc.integer({ max: 6000, min: 1 }), width: fc.integer({ max: 6000, min: 1 }) });
const paddingArb = fc.double({ max: UI_CAPTURE_LIMITS.maxPadding, min: 0, noNaN: true });

describe('INV UC-01: capture height is whole and even', () => {
  it('gives a whole, even 16:9 height inside the limits for every integer width', () => {
    for (let width = UI_CAPTURE_LIMITS.minWidth; width <= UI_CAPTURE_LIMITS.maxWidth; width += 1) {
      const { size } = resolveUiCaptureRequest({ width });
      expect(Number.isInteger(size.height) && size.height % 2 === 0, `width ${width}`).toBe(true);
      expect(size.height * 16).toBe(size.width * 9);
      expect(size.width >= UI_CAPTURE_LIMITS.minWidth && size.width <= UI_CAPTURE_LIMITS.maxWidth).toBe(true);
    }
  });

  it('holds for fractional widths too', () => {
    fc.assert(fc.property(fc.double({ max: UI_CAPTURE_LIMITS.maxWidth, min: UI_CAPTURE_LIMITS.minWidth, noNaN: true }), (width) => {
      const { size } = resolveUiCaptureRequest({ width });
      expect(size.height % 2).toBe(0);
      expect(Math.abs(size.width - width)).toBeLessThanOrEqual(16);
    }));
  });
});

describe('INV UC-02: the capture box', () => {
  it('fits the padded area, is centered and keeps the image aspect', () => {
    fc.assert(fc.property(fc.integer({ max: 120, min: 30 }), imageArb, paddingArb, (k, image, padding) => {
      const size = { height: 18 * k, width: 32 * k };
      const box = uiCaptureBox(size, image, padding);
      const inset = size.height * padding;
      const reach = size.width;
      expect(box.x >= inset - 1e-9 * reach && box.y >= inset - 1e-9 * reach).toBe(true);
      expect(box.x + box.width <= size.width - inset + 1e-9 * reach).toBe(true);
      expect(box.y + box.height <= size.height - inset + 1e-9 * reach).toBe(true);
      expect(near(box.x * 2 + box.width, size.width, reach)).toBe(true);
      expect(near(box.y * 2 + box.height, size.height, reach)).toBe(true);
      expect(near(box.width * image.height, box.height * image.width, box.width * image.height)).toBe(true);
      const touches = near(box.width, size.width - inset * 2, reach) || near(box.height, size.height - inset * 2, reach);
      expect(touches).toBe(true);
    }));
  });
});

describe('INV UC-03: the capture layer renders at the capture box', () => {
  it('places the asset layer exactly on uiCaptureBox', () => {
    fc.assert(fc.property(fc.integer({ max: 3840, min: 960 }), imageArb, paddingArb, (width, image, padding) => {
      let next = 0;
      const request = resolveUiCaptureRequest({ padding, width });
      const snapshot = uiCaptureArtboardSnapshot({ brandPalette: BRAND, createId: () => String(++next), image: { ...image, url: 'data:image/png;base64,AA==' }, request, shaderSequence: SEQUENCE });
      const capture = snapshot.assets[0]!;
      const bounds = canvasLayerBounds(capture.transform, designLayerGeometry(capture.id, snapshot.dimensions));
      const box = uiCaptureBox(snapshot.dimensions, image, request.padding);
      for (const [actual, expected] of [[bounds.left, box.x], [bounds.top, box.y], [bounds.width, box.width], [bounds.height, box.height]] as const) {
        expect(near(actual, expected, 4000, 1e-9)).toBe(true);
      }
    }));
  });
});

describe('INV UC-04: capture requests are validated', () => {
  it('rejects unknown fields, a height, and numbers out of range', () => {
    const known = ['height', 'image', 'materialId', 'name', 'padding', 'palette', 'preset', 'radius', 'settings', 'shadow', 'width'];
    fc.assert(fc.property(fc.string({ maxLength: 8 }).filter((key) => !known.includes(key)), (key) => {
      expect(() => resolveUiCaptureRequest({ [key]: 1 })).toThrow('Unknown design.capture field');
    }));
    expect(() => resolveUiCaptureRequest({ height: 900 })).toThrow('16:9');
    fc.assert(fc.property(fc.oneof(fc.double({ max: 959.999, noNaN: true }), fc.double({ min: 3840.001, noNaN: true }), fc.constant(Number.NaN)), (width) => {
      expect(() => resolveUiCaptureRequest({ width })).toThrow(RangeError);
    }));
  });
});
