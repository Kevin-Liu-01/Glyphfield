import { describe, expect, it } from 'vitest';

import {
  alignCanvasSelection,
  canvasLayerBounds,
  canvasLayerDimensions,
  canvasLayerHullBounds,
  canvasSelectionBounds,
  MIN_CANVAS_LAYER_SCALE,
  nextCanvasLayerSelection,
  normalizeCanvasRotation,
  resizeCanvasLayerBox,
  resizeCanvasLayerScale,
  rotateCanvasVector,
  rotatedCanvasExtent,
  sameCanvasLayerBox,
  type CanvasLayerAlignment,
  type CanvasLayerGeometry,
  type CanvasLayerTransform,
  type CanvasPointerMode,
} from '../canvasInteraction';
import { arrangeCanvasUnits } from '../designLabArrange';
import { finiteCoord, layerGeometryArb, layerTransformArb, near, positiveScale, rotationArb } from './arbitraries/geometry';
import { fc } from './property';

// Invariants GI-01 to GI-09 and AR-01 in invariants/INVARIANTS.md.

const size = fc.double({ max: 2_000, min: 0, noNaN: true });
const itemArb = fc.record({ geometry: layerGeometryArb, transform: layerTransformArb });

describe('INV GI-01: rotation normal form', () => {
  it('is finite, in (-180, 180], never -0, and idempotent', () => {
    fc.assert(fc.property(fc.double(), (degrees) => {
      const rotation = normalizeCanvasRotation(degrees);
      expect(Number.isFinite(rotation)).toBe(true);
      expect(rotation > -180 && rotation <= 180).toBe(true);
      expect(Object.is(rotation, -0)).toBe(false);
      expect(normalizeCanvasRotation(rotation)).toBe(rotation);
    }), { numRuns: 2_000 });
  });

  it('keeps the angle modulo 360', () => {
    fc.assert(fc.property(fc.double({ max: 1e6, min: -1e6, noNaN: true }), (degrees) => {
      const turns = (degrees - normalizeCanvasRotation(degrees)) / 360;
      expect(Math.abs(turns - Math.round(turns))).toBeLessThan(1e-9);
    }));
  });
});

describe('INV GI-02: rotated hull', () => {
  it('is the smallest axis-aligned box around the rotated corners, symmetric in the angle', () => {
    fc.assert(fc.property(size, size, rotationArb, (width, height, degrees) => {
      const extent = rotatedCanvasExtent(width, height, degrees);
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
        .map(([sx, sy]) => rotateCanvasVector({ x: sx! * width / 2, y: sy! * height / 2 }, degrees));
      const reach = width + height;
      expect(near(extent.width / 2, Math.max(...corners.map(({ x }) => Math.abs(x))), reach, 1e-9)).toBe(true);
      expect(near(extent.height / 2, Math.max(...corners.map(({ y }) => Math.abs(y))), reach, 1e-9)).toBe(true);
      for (const other of [rotatedCanvasExtent(width, height, -degrees), rotatedCanvasExtent(width, height, degrees + 180)]) {
        expect(near(other.width, extent.width, reach, 1e-9)).toBe(true);
        expect(near(other.height, extent.height, reach, 1e-9)).toBe(true);
      }
    }));
  });
});

describe('INV GI-03: selection bounds and alignment', () => {
  it('contains every hull', () => {
    fc.assert(fc.property(fc.array(itemArb, { maxLength: 6, minLength: 1 }), (items) => {
      const bounds = canvasSelectionBounds(items)!;
      for (const { geometry, transform } of items) {
        const hull = canvasLayerHullBounds(transform, geometry);
        expect(hull.left >= bounds.left && hull.right <= bounds.right && hull.top >= bounds.top && hull.bottom <= bounds.bottom).toBe(true);
      }
    }));
  });

  it('moves every item by one delta and puts the selection edge on the canvas edge', () => {
    const alignment = fc.constantFrom<CanvasLayerAlignment>('left', 'horizontal-center', 'right', 'top', 'vertical-center', 'bottom');
    fc.assert(fc.property(fc.array(itemArb, { maxLength: 5, minLength: 1 }), size, size, alignment, (items, width, height, edge) => {
      const moved = alignCanvasSelection(items, width, height, edge);
      const deltas = moved.map((transform, index) => [transform.x - items[index]!.transform.x, transform.y - items[index]!.transform.y]);
      for (const [dx, dy] of deltas) {
        expect(near(dx!, deltas[0]![0]!, 10_000)).toBe(true);
        expect(near(dy!, deltas[0]![1]!, 10_000)).toBe(true);
      }
      const after = canvasSelectionBounds(moved.map((transform, index) => ({ geometry: items[index]!.geometry, transform })))!;
      const expected: Record<CanvasLayerAlignment, [number, number]> = {
        bottom: [after.bottom, height],
        'horizontal-center': [after.centerX, width / 2],
        left: [after.left, 0],
        right: [after.right, width],
        top: [after.top, 0],
        'vertical-center': [after.centerY, height / 2],
      };
      const [actual, target] = expected[edge];
      expect(near(actual, target, 50_000)).toBe(true);
    }));
  });
});

const OPPOSITE: Record<Exclude<CanvasPointerMode, 'move' | 'rotate'>, [number, number]> = {
  resize: [-1, -1],
  'resize-bottom': [0, -1],
  'resize-bottom-left': [1, -1],
  'resize-left': [1, 0],
  'resize-right': [-1, 0],
  'resize-top': [0, 1],
  'resize-top-left': [1, 1],
  'resize-top-right': [-1, 1],
};

function worldAnchor(transform: CanvasLayerTransform, geometry: CanvasLayerGeometry, rotation: number, [ax, ay]: [number, number]) {
  const { height, width } = canvasLayerDimensions(transform, geometry);
  const offset = rotateCanvasVector({ x: ax * width / 2, y: ay * height / 2 }, rotation);
  return {
    x: geometry.baseX + geometry.baseWidth / 2 + transform.x + offset.x,
    y: geometry.baseY + geometry.baseHeight / 2 + transform.y + offset.y,
  };
}

describe('INV GI-04: box resize keeps the opposite side fixed', () => {
  it('leaves the opposite edge or corner where it was, at any rotation', () => {
    const mode = fc.constantFrom(...Object.keys(OPPOSITE) as (keyof typeof OPPOSITE)[]);
    fc.assert(fc.property(layerTransformArb, layerGeometryArb, mode, finiteCoord, finiteCoord, rotationArb, (start, geometry, pointer, dx, dy, rotation) => {
      const next = resizeCanvasLayerBox(start, geometry, pointer, { x: dx, y: dy }, rotation);
      const before = worldAnchor(start, geometry, rotation, OPPOSITE[pointer]);
      const after = worldAnchor(next, geometry, rotation, OPPOSITE[pointer]);
      expect(near(after.x, before.x, 50_000, 1e-9)).toBe(true);
      expect(near(after.y, before.y, 50_000, 1e-9)).toBe(true);
      expect(next.widthScale!).toBeGreaterThanOrEqual(Math.min(MIN_CANVAS_LAYER_SCALE, start.widthScale ?? start.scale));
    }));
  });
});

describe('INV GI-05: one minimum scale', () => {
  it('leaves the box unchanged on a zero-delta resize when the layer is at least the minimum scale', () => {
    fc.assert(fc.property(layerTransformArb, layerGeometryArb, fc.constantFrom(...Object.keys(OPPOSITE) as (keyof typeof OPPOSITE)[]), (start, geometry, pointer) => {
      const next = resizeCanvasLayerBox(start, geometry, pointer, { x: 0, y: 0 }, start.rotation ?? 0);
      expect(sameCanvasLayerBox({ geometry, transform: start }, { geometry, transform: next }, 1e-6)).toBe(true);
    }));
  });

  // Open counterexample, listed for Kevin: loading clamps scales to 0.01, a resize to 0.02.
  it.fails('leaves a 0.01-scale layer unchanged on a zero-delta resize', () => {
    const start = { scale: 0.01, x: 0, y: 0 };
    const geometry = { baseHeight: 100, baseWidth: 100, baseX: 0, baseY: 0 };
    const next = resizeCanvasLayerBox(start, geometry, 'resize-right', { x: 0, y: 0 });
    expect(sameCanvasLayerBox({ geometry, transform: start }, { geometry, transform: next })).toBe(true);
  });
});

describe('INV GI-08: selection toggling', () => {
  const ids = fc.uniqueArray(fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f'), { maxLength: 6 });
  it('never duplicates, and an additive click selects every target or clears them all', () => {
    fc.assert(fc.property(ids, ids.filter((targets) => targets.length > 0), fc.boolean(), (current, targets, additive) => {
      const next = nextCanvasLayerSelection(current, targets, targets[0]!, additive);
      expect(new Set(next).size).toBe(next.length);
      if (!additive) return;
      const allSelected = targets.every((id) => current.includes(id));
      if (allSelected) expect(next).toEqual(current.filter((id) => !targets.includes(id)));
      else expect(new Set(next)).toEqual(new Set([...current, ...targets]));
    }));
  });
});

describe('INV GI-09: uniform resize keeps the aspect ratio', () => {
  it('scales width and height by the same factor', () => {
    fc.assert(fc.property(positiveScale, positiveScale, positiveScale, fc.double({ max: 4, min: -4, noNaN: true }), (scale, widthScale, heightScale, delta) => {
      const next = resizeCanvasLayerScale({ heightScale, scale, widthScale, x: 0, y: 0 }, delta);
      expect(near(next.widthScale! / next.heightScale!, widthScale / heightScale, 1, 1e-12)).toBe(true);
      expect(next.scale).toBeGreaterThanOrEqual(MIN_CANVAS_LAYER_SCALE);
    }));
  });
});

describe('INV AR-01: distribution', () => {
  it('gives neighbours equal gaps and keeps the outermost units in place', () => {
    const units = fc.array(itemArb.map((item) => [item]), { maxLength: 6, minLength: 3 });
    fc.assert(fc.property(units, fc.constantFrom('distribute-horizontal' as const, 'distribute-vertical' as const), (input, arrangement) => {
      const offsets = arrangeCanvasUnits(input, arrangement);
      const axis = arrangement === 'distribute-horizontal' ? 'x' : 'y';
      const [start, end] = axis === 'x' ? ['left', 'right'] as const : ['top', 'bottom'] as const;
      const boxes = input.map((items, index) => {
        const box = canvasSelectionBounds(items)!;
        return { end: box[end] + offsets[index]![axis], index, start: box[start] + offsets[index]![axis], original: box[start] };
      });
      const order = [...boxes].sort((a, b) => a.original - b.original || a.index - b.index);
      expect(offsets[order[0]!.index]![axis]).toBe(0);
      expect(offsets[order.at(-1)!.index]![axis]).toBe(0);
      const gaps = order.slice(1).map((box, index) => box.start - order[index]!.end);
      for (const gap of gaps) expect(near(gap, gaps[0]!, 100_000)).toBe(true);
    }));
  });
});

describe('canvasLayerBounds', () => {
  it('centers the box on base center plus offset', () => {
    fc.assert(fc.property(layerTransformArb, layerGeometryArb, (transform, geometry) => {
      const bounds = canvasLayerBounds(transform, geometry);
      expect(near((bounds.left + bounds.right) / 2, bounds.centerX, 50_000)).toBe(true);
      expect(near(bounds.right - bounds.left, bounds.width, 50_000)).toBe(true);
    }));
  });
});
