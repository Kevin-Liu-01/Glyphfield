// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';

import {
  alignCanvasSelection,
  type CanvasLayerAlignment,
  canvasLayerBounds,
  canvasLayerDimensions,
  type CanvasLayerGeometry,
  canvasLayerHullBounds,
  type CanvasLayerTransform,
  type CanvasPointerMode,
  canvasSelectionBounds,
  isCanvasTextEditingTarget,
  MIN_CANVAS_LAYER_SCALE,
  nextCanvasLayerSelection,
  normalizeCanvasRotation,
  resizeCanvasLayerBox,
  resizeCanvasLayerScale,
  rotateCanvasVector,
  rotatedCanvasExtent,
  sameCanvasLayerBox,
} from '../canvasInteraction';
import { arrangeCanvasUnits } from '../designLabArrange';
import {
  finiteCoord,
  layerGeometryArb,
  layerTransformArb,
  near,
  positiveScale,
  rotationArb,
} from './arbitraries/geometry';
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

// Lane C: fixed bugs as properties (bug-properties/RESULTS.md).

afterEach(() => document.body.replaceChildren());

// ---------------------------------------------------------------------------
// 07c79dc-f: native text editing targets
// ---------------------------------------------------------------------------

const FORM_CONTROL_TAGS = new Set(['input', 'textarea', 'select']);
// Valid keywords are ASCII case-insensitive; anything else is invalid and inherits.
// happy-dom 20.11.6 ignores the selector `i` flag, so `[contenteditable="false" i]`
// misses 'FALSE' there (browsers match it). Upper-case keywords therefore appear
// only where happy-dom's own isContentEditable, which lower-cases, decides: no
// upper-case 'false', and none at all above a non-HTML (SVG) target.
const CONTENTEDITABLE_VALUES = [undefined, '', 'true', 'TRUE', 'True', 'plaintext-only', 'PLAINTEXT-ONLY', 'false', 'inherit', 'bogus'] as const;

type ChainNode = { contenteditable: (typeof CONTENTEDITABLE_VALUES)[number]; tag: string };

const chainNodeArb: fc.Arbitrary<ChainNode> = fc.record({
  contenteditable: fc.constantFrom(...CONTENTEDITABLE_VALUES),
  tag: fc.oneof(
    { arbitrary: fc.constantFrom('div', 'span', 'p', 'section', 'button'), weight: 6 },
    { arbitrary: fc.constantFrom('input', 'textarea', 'select'), weight: 1 },
  ),
});

type Target = { kind: 'element'; svgLeaf: boolean } | { kind: 'text' } | { kind: 'document' } | { kind: 'window' } | { kind: 'null' };

const targetArb: fc.Arbitrary<Target> = fc.oneof(
  { arbitrary: fc.boolean().map((svgLeaf) => ({ kind: 'element' as const, svgLeaf })), weight: 8 },
  { arbitrary: fc.constantFrom<Target>({ kind: 'text' }, { kind: 'document' }, { kind: 'window' }, { kind: 'null' }), weight: 1 },
);

/** Spec model: a form control ancestor-or-self, else the nearest valid contenteditable value decides. */
function expectedEditing(chain: readonly ChainNode[]): boolean {
  if (chain.some(({ tag }) => FORM_CONTROL_TAGS.has(tag))) return true;
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const value = chain[index]!.contenteditable?.toLowerCase();
    if (value === '' || value === 'true' || value === 'plaintext-only') return true;
    if (value === 'false') return false;
  }
  return false;
}

function buildChain(chain: readonly ChainNode[], svgLeaf: boolean): Element {
  const host = document.createElement('div');
  document.body.append(host);
  let parent: Element = host;
  chain.forEach(({ contenteditable, tag }, index) => {
    const element = svgLeaf && index === chain.length - 1
      ? document.createElementNS('http://www.w3.org/2000/svg', 'text')
      : document.createElement(tag);
    if (contenteditable !== undefined) element.setAttribute('contenteditable', contenteditable);
    parent.append(element);
    parent = element;
  });
  return parent;
}

describe('bug 07c79dc-f: every native editing host blocks canvas shortcuts', () => {
  it('treats an element as editing exactly when a form control or the nearest valid contenteditable host says so', () => {
    fc.assert(fc.property(fc.array(chainNodeArb, { maxLength: 6, minLength: 1 }), targetArb, (generated, target) => {
      document.body.replaceChildren();
      const svgLeaf = target.kind === 'element' && target.svgLeaf && !FORM_CONTROL_TAGS.has(generated.at(-1)!.tag);
      const chain = svgLeaf
        ? generated.map((node) => ({ ...node, contenteditable: node.contenteditable?.toLowerCase() as ChainNode['contenteditable'] }))
        : generated;
      const leaf = buildChain(chain, svgLeaf);
      switch (target.kind) {
        case 'element':
          expect(isCanvasTextEditingTarget(leaf)).toBe(expectedEditing(chain));
          break;
        case 'text': {
          const text = document.createTextNode('typed');
          leaf.append(text);
          expect(isCanvasTextEditingTarget(text)).toBe(false);
          break;
        }
        case 'document':
          expect(isCanvasTextEditingTarget(document)).toBe(false);
          break;
        case 'window':
          expect(isCanvasTextEditingTarget(window)).toBe(false);
          break;
        case 'null':
          expect(isCanvasTextEditingTarget(null)).toBe(false);
          break;
      }
    }));
  });
});

// ---------------------------------------------------------------------------
// be8d1d4-a / be8d1d4-b: uncapped resizing
// ---------------------------------------------------------------------------

const MIN_SCALE = 0.02;

// Start scales stay at or above the 0.02 resize floor. Lane D's GI-05 owns
// layers below it (normalizeCanvasLayerTransform's 0.01 floor).
const scaleArb = fc.double({ max: 12, min: MIN_SCALE, noNaN: true });
const coordinateArb = fc.double({ max: 2_000, min: -2_000, noNaN: true });
const geometryArb = fc.record({
  baseHeight: fc.double({ max: 2_000, min: 1, noNaN: true }),
  baseWidth: fc.double({ max: 2_000, min: 1, noNaN: true }),
});

const transformArb: fc.Arbitrary<CanvasLayerTransform> = fc.record({
  heightScale: scaleArb,
  rotation: fc.double({ max: 180, min: -179.999, noNaN: true }),
  scale: scaleArb,
  widthScale: scaleArb,
  x: coordinateArb,
  y: coordinateArb,
}, { requiredKeys: ['scale', 'x', 'y'] });

function closeTo(actual: number, expected: number, relative = 1e-9) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(relative * Math.max(1, Math.abs(expected)));
}

describe('bug be8d1d4-a: corner resize keeps fitted layers proportional and uncapped', () => {
  it('sets scale to max(scale + delta, 0.02) and keeps the rendered width:height ratio', () => {
    fc.assert(fc.property(transformArb, geometryArb, fc.double({ max: 20, min: -20, noNaN: true }), (transform, geometry, delta) => {
      const resized = resizeCanvasLayerScale(transform, delta);
      const nextScale = Math.max(transform.scale + delta, MIN_SCALE);
      expect(resized.scale).toBe(nextScale);
      expect([resized.x, resized.y, resized.rotation]).toEqual([transform.x, transform.y, transform.rotation]);

      if (transform.widthScale === undefined && transform.heightScale === undefined) {
        expect(resized).toEqual({ ...transform, scale: nextScale });
        return;
      }
      const before = canvasLayerDimensions(transform, geometry);
      const after = canvasLayerDimensions(resized, geometry);
      closeTo(after.width / after.height, before.width / before.height);
      // Both sides grow or shrink by the same factor as the scale.
      closeTo(after.width / before.width, nextScale / transform.scale);
    }));
  });
});

const RESIZE_MODES = ['resize', 'resize-bottom', 'resize-bottom-left', 'resize-left', 'resize-right', 'resize-top', 'resize-top-left', 'resize-top-right'] as const satisfies readonly CanvasPointerMode[];
const MOVES_RIGHT: ReadonlySet<CanvasPointerMode> = new Set(['resize', 'resize-right', 'resize-top-right']);
const MOVES_LEFT: ReadonlySet<CanvasPointerMode> = new Set(['resize-left', 'resize-top-left', 'resize-bottom-left']);
const MOVES_BOTTOM: ReadonlySet<CanvasPointerMode> = new Set(['resize', 'resize-bottom', 'resize-bottom-left']);
const MOVES_TOP: ReadonlySet<CanvasPointerMode> = new Set(['resize-top', 'resize-top-left', 'resize-top-right']);

// Pointer deltas reach well past the old [0.2, 3] clamp in both directions.
const deltaArb = fc.record({ x: fc.double({ max: 20_000, min: -20_000, noNaN: true }), y: fc.double({ max: 20_000, min: -20_000, noNaN: true }) });
const boxRotationArb = fc.oneof(fc.constant(0), fc.double({ max: 180, min: -179.999, noNaN: true }));

function rotate(vector: { x: number; y: number }, degrees: number) {
  const radians = degrees * Math.PI / 180;
  return { x: vector.x * Math.cos(radians) - vector.y * Math.sin(radians), y: vector.x * Math.sin(radians) + vector.y * Math.cos(radians) };
}

/** The world point of the edge or corner opposite the dragged one. */
function fixedAnchor(transform: CanvasLayerTransform, geometry: { baseHeight: number; baseWidth: number }, mode: CanvasPointerMode, rotation: number) {
  const { height, width } = canvasLayerDimensions(transform, geometry);
  const side = { x: MOVES_RIGHT.has(mode) ? -1 : MOVES_LEFT.has(mode) ? 1 : 0, y: MOVES_BOTTOM.has(mode) ? -1 : MOVES_TOP.has(mode) ? 1 : 0 };
  const offset = rotation ? rotate({ x: side.x * width / 2, y: side.y * height / 2 }, rotation) : { x: side.x * width / 2, y: side.y * height / 2 };
  return { x: transform.x + offset.x, y: transform.y + offset.y };
}

describe('bug be8d1d4-b: edge and corner resizes have only the 0.02 floor', () => {
  it('sets each dragged axis to max(start ± delta / base, 0.02) and keeps the opposite edge fixed', () => {
    fc.assert(fc.property(transformArb, geometryArb, fc.constantFrom(...RESIZE_MODES), deltaArb, boxRotationArb, (start, geometry, mode, delta, rotation) => {
      const resized = resizeCanvasLayerBox(start, geometry, mode, delta, rotation);
      const local = rotation ? rotate(delta, -rotation) : delta;
      const startWidth = start.widthScale ?? start.scale;
      const startHeight = start.heightScale ?? start.scale;
      const expectedWidth = MOVES_RIGHT.has(mode) ? Math.max(startWidth + local.x / geometry.baseWidth, MIN_SCALE)
        : MOVES_LEFT.has(mode) ? Math.max(startWidth - local.x / geometry.baseWidth, MIN_SCALE) : startWidth;
      const expectedHeight = MOVES_BOTTOM.has(mode) ? Math.max(startHeight + local.y / geometry.baseHeight, MIN_SCALE)
        : MOVES_TOP.has(mode) ? Math.max(startHeight - local.y / geometry.baseHeight, MIN_SCALE) : startHeight;

      if (rotation === 0) {
        expect(resized.widthScale).toBe(expectedWidth);
        expect(resized.heightScale).toBe(expectedHeight);
      } else {
        closeTo(resized.widthScale!, expectedWidth);
        closeTo(resized.heightScale!, expectedHeight);
      }
      expect(resized.scale).toBe(start.scale);

      const before = fixedAnchor(start, geometry, mode, rotation);
      const after = fixedAnchor(resized, geometry, mode, rotation);
      closeTo(after.x, before.x, 1e-7);
      closeTo(after.y, before.y, 1e-7);
    }));
  });
});
