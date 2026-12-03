import type { CanvasLayerGeometry, CanvasLayerTransform } from '../../canvasInteraction';
import { fc } from '../property';

/** Finite canvas coordinates on the scale artboards use (no NaN, no infinities). */
export const finiteCoord = fc.double({ max: 5_000, min: -5_000, noDefaultInfinity: true, noNaN: true });

/** A layer scale the editor can produce: normalizeCanvasLayerTransform keeps it at 0.01 or more. */
export const positiveScale = fc.double({ max: 8, min: 0.02, noDefaultInfinity: true, noNaN: true });

/** Degrees, including values outside (-180, 180] that saved sources may hold. */
export const rotationArb = fc.oneof(
  fc.double({ max: 720, min: -720, noDefaultInfinity: true, noNaN: true }),
  fc.constantFrom(0, 90, -90, 180, -180, 270, 360, 45, -45)
);

export const layerTransformArb: fc.Arbitrary<CanvasLayerTransform> = fc.record(
  {
    heightScale: positiveScale,
    rotation: rotationArb,
    scale: positiveScale,
    widthScale: positiveScale,
    x: finiteCoord,
    y: finiteCoord,
  },
  { requiredKeys: ['scale', 'x', 'y'] }
);

export const surfaceDimensionsArb = fc.record({
  height: fc.integer({ max: 4096, min: 120 }),
  width: fc.integer({ max: 4096, min: 120 }),
});

/** A layer's default box inside a surface, as designLayerGeometry builds it. */
export const layerGeometryArb: fc.Arbitrary<CanvasLayerGeometry> = fc
  .record({
    baseHeight: fc.double({ max: 2_000, min: 1, noNaN: true }),
    baseWidth: fc.double({ max: 2_000, min: 1, noNaN: true }),
    baseX: finiteCoord,
    baseY: finiteCoord,
  });

/** An artboard or the canvas, placed somewhere in the workspace. */
export const surfaceArb = fc.record(
  {
    displayScale: fc.double({ max: 4, min: 0.05, noNaN: true }),
    id: fc.constantFrom('artboard-a', 'artboard-b', 'artboard-canvas'),
    snapshot: fc.record({ dimensions: surfaceDimensionsArb }),
    x: finiteCoord,
    y: finiteCoord,
  },
  { requiredKeys: ['id', 'snapshot', 'x', 'y'] }
);

/** Relative closeness for floating-point results of exact real-number identities. */
export function near(actual: number, expected: number, scale = 1, tolerance = 1e-7): boolean {
  return Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected), Math.abs(scale));
}
