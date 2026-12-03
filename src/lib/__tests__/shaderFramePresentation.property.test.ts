// @vitest-environment happy-dom
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { fc } from './property';

type PresentationModule = typeof import('../shaderFramePresentation');
type Bounds = { height: number; width: number; x: number; y: number };
type Step = { amount: string; kind: 'brightness' | 'contrast' | 'saturate' };

/** A fresh module instance: grain preloaded, and the one-time filter probe answering `filtersWork`. */
async function loadPresentation(filtersWork: boolean): Promise<PresentationModule> {
  vi.resetModules();
  vi.stubGlobal('Image', vi.fn(function () {
    const image = document.createElement('img');
    Object.defineProperties(image, { naturalHeight: { value: 160 }, naturalWidth: { value: 160 } });
    Object.defineProperty(image, 'src', { configurable: true, value: '', writable: true });
    image.decode = vi.fn(async () => {});
    queueMicrotask(() => image.dispatchEvent(new Event('load')));
    return image;
  }));
  const presentation = await import('../shaderFramePresentation');
  await presentation.preloadShaderFramePresentation({ grainOpacity: 0.5 });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (this.width === 1 && this.height === 1) {
      // The probe draws one red pixel through brightness/contrast/saturate; working filters return grey 77.
      return { fillRect: vi.fn(), fillStyle: '', filter: 'none',
        getImageData: () => ({ data: new Uint8ClampedArray(filtersWork ? [77, 77, 77, 255] : [255, 0, 0, 255]) }) } as unknown as CanvasRenderingContext2D;
    }
    return scratchContext(this);
  } as unknown as typeof HTMLCanvasElement.prototype.getContext);
  return presentation;
}

/** Grain and software-filter passes on an intermediate canvas, recorded per canvas. */
const scratchPasses = new WeakMap<HTMLCanvasElement, Array<{ alpha: number; operation: string }>>();
function scratchContext(canvas: HTMLCanvasElement) {
  const passes: Array<{ alpha: number; operation: string }> = [];
  scratchPasses.set(canvas, passes);
  const context = {
    clearRect: vi.fn(),
    createPattern: vi.fn(() => ({})),
    drawImage: vi.fn(),
    fillRect: vi.fn(() => { passes.push({ alpha: context.globalAlpha, operation: context.globalCompositeOperation }); }),
    fillStyle: '' as unknown,
    filter: 'none',
    getImageData: vi.fn((_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(4 * Math.min(4, width * height)) })),
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    putImageData: vi.fn(),
    scale: vi.fn(),
    setTransform: vi.fn(),
  };
  return context as unknown as CanvasRenderingContext2D;
}

/** The caller's context: a transform, and what each drawImage saw. */
function destination(transform = { a: 1, b: 0, c: 0, d: 1 }) {
  const draws: Array<{ args: unknown[]; filter: string }> = [];
  const context = {
    drawImage: vi.fn((...args: unknown[]) => { draws.push({ args, filter: context.filter }); }),
    filter: 'none',
    getTransform: () => transform as DOMMatrix,
    globalAlpha: 0.6,
    restore: vi.fn(),
    save: vi.fn(),
  };
  return { context: context as unknown as CanvasRenderingContext2D, draws, raw: context };
}

let imageCounter = 0;

/** A decoded saved PNG or a live shader canvas, fresh each run so no cache applies. */
function sourceImage(live: boolean): CanvasImageSource {
  if (live) {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 600;
    return canvas;
  }
  const image = document.createElement('img');
  Object.defineProperty(image, 'naturalWidth', { value: 800 });
  Object.defineProperty(image, 'naturalHeight', { value: 600 });
  imageCounter += 1;
  image.src = `data:image/png;base64,${imageCounter}`;
  return image;
}

const stepArb: fc.Arbitrary<Step> = fc.record({
  amount: fc.oneof(
    fc.constant('1'),
    fc.tuple(fc.nat({ max: 3 }), fc.option(fc.nat({ max: 99 }), { nil: undefined }))
      .map(([whole, fraction]) => fraction === undefined ? `${whole}` : `${whole}.${fraction}`),
  ),
  kind: fc.constantFrom('brightness', 'contrast', 'saturate'),
});
const filterText = (steps: readonly Step[]) => steps.map(({ amount, kind }) => `${kind}(${amount})`).join(' ');
const changesPixels = (steps: readonly Step[]) => steps.some(({ amount }) => Number(amount) !== 1);

describe('bug dbc5ed8-k: grain and software filters composite at device-pixel size', () => {
  let presentation: PresentationModule;
  beforeAll(async () => { presentation = await loadPresentation(false); });
  afterAll(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  const scaleArb = fc.double({ max: 4, min: 0.5, noNaN: true });
  const angleArb = fc.double({ max: Math.PI, min: -Math.PI, noNaN: true });

  it('draws an intermediate of ceil(w*sx) x ceil(h*sy) into the unchanged destination rect', () => {
    fc.assert(fc.property(
      fc.record({ height: fc.integer({ max: 2_000, min: 3 }), width: fc.integer({ max: 2_000, min: 3 }), x: fc.integer({ max: 500, min: -500 }), y: fc.integer({ max: 500, min: -500 }) }),
      fc.record({ angle: angleArb, skew: angleArb, sx: scaleArb, sy: scaleArb }),
      fc.record({ filter: fc.array(stepArb, { maxLength: 3, minLength: 1 }).filter(changesPixels), live: fc.boolean(), mode: fc.constantFrom('grain', 'filter', 'both') }),
      (bounds: Bounds, { angle, skew, sx, sy }, { filter, live, mode }) => {
        const transform = { a: sx * Math.cos(angle), b: sx * Math.sin(angle), c: -sy * Math.sin(angle + skew), d: sy * Math.cos(angle + skew) };
        const { context, draws } = destination(transform);
        const image = sourceImage(live);
        // Grain alone, the software filter fallback alone, or both.
        const recorded = {
          ...(mode === 'grain' ? {} : { filter: filterText(filter) }),
          ...(mode === 'filter' ? {} : { grainOpacity: 0.3 }),
        };
        presentation.drawShaderFramePresentation(context, image, recorded, bounds);
        expect(draws).toHaveLength(1);
        const [source, ...rect] = draws[0]!.args as [HTMLCanvasElement, number, number, number, number];
        expect(rect).toEqual([bounds.x, bounds.y, bounds.width, bounds.height]);
        expect(source).not.toBe(image);
        expect([source.width, source.height]).toEqual([
          Math.max(1, Math.ceil(bounds.width * Math.hypot(transform.a, transform.b))),
          Math.max(1, Math.ceil(bounds.height * Math.hypot(transform.c, transform.d))),
        ]);
      },
    ));
  });
});

describe('bug eb50fc0-n: still export draws the preview\'s filter and grain, from validated presentation only', () => {
  let presentation: PresentationModule;
  beforeAll(async () => { presentation = await loadPresentation(true); });
  afterAll(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  const validArb = fc.record({
    filter: fc.oneof(fc.array(stepArb, { maxLength: 3, minLength: 1 }).map(filterText), fc.constantFrom('none', '')),
    grainOpacity: fc.double({ max: 1, min: 0, noNaN: true }),
    grainTileSize: fc.double({ max: 16_384, min: Number.MIN_VALUE, noNaN: true }),
  }, { requiredKeys: [] });
  const invalidFieldArb = fc.oneof(
    fc.record({ filter: fc.constantFrom<unknown>('url(#remote)', 'blur(4px)', 'brightness(-1)', 'brightness(1) contrast(1) saturate(1) brightness(1)', 'BRIGHTNESS(1)', 12, null, {}) }),
    fc.record({ grainOpacity: fc.constantFrom<unknown>(Number.NaN, Infinity, -0.01, 1.01, '0.5', null) }),
    fc.record({ grainTileSize: fc.constantFrom<unknown>(0, -1, 16_384.5, Infinity, Number.NaN, '160') }),
  );

  it('accepts exactly absent values and objects with a numeric filter, opacity in [0,1] and tile size in (0,16384]', () => {
    fc.assert(fc.property(validArb, (value) => {
      const normalized = presentation.normalizeShaderFramePresentation(value);
      expect(normalized).toEqual({
        ...(value.filter ? { filter: value.filter } : {}),
        ...(value.grainOpacity !== undefined ? { grainOpacity: value.grainOpacity } : {}),
        ...(value.grainTileSize !== undefined ? { grainTileSize: value.grainTileSize } : {}),
      });
    }));
    fc.assert(fc.property(validArb, invalidFieldArb, (value, invalid) => {
      expect(() => presentation.normalizeShaderFramePresentation({ ...value, ...invalid })).toThrow(TypeError);
    }));
    fc.assert(fc.property(fc.constantFrom<unknown>([], 'brightness(1)', 3, true), (value) => {
      expect(() => presentation.normalizeShaderFramePresentation(value)).toThrow(TypeError);
    }));
    expect(presentation.normalizeShaderFramePresentation(undefined)).toEqual({});
    expect(presentation.normalizeShaderFramePresentation(null)).toEqual({});
  });

  it('draws the source with the recorded grain and filter, inside one balanced save/restore', () => {
    fc.assert(fc.property(
      fc.record({ filter: fc.option(fc.array(stepArb, { maxLength: 3, minLength: 1 }), { nil: undefined }), grainOpacity: fc.option(fc.double({ max: 1, min: 0, noNaN: true }), { nil: undefined }), live: fc.boolean() }),
      fc.record({ height: fc.integer({ max: 900, min: 3 }), width: fc.integer({ max: 900, min: 3 }), x: fc.integer({ max: 99, min: -99 }), y: fc.integer({ max: 99, min: -99 }) }),
      ({ filter, grainOpacity, live }, bounds: Bounds) => {
        const { context, draws, raw } = destination();
        const image = sourceImage(live);
        presentation.drawShaderFramePresentation(context, image, { filter: filter && filterText(filter), grainOpacity }, bounds);
        expect(draws).toHaveLength(1);
        const [source, ...rect] = draws[0]!.args as [CanvasImageSource, number, number, number, number];
        expect(rect).toEqual([bounds.x, bounds.y, bounds.width, bounds.height]);
        // Native canvas filters: the destination draws through the recorded CSS filter.
        expect(draws[0]!.filter).toBe(filter && changesPixels(filter) ? filterText(filter) : 'none');
        if (grainOpacity) {
          expect(source).not.toBe(image);
          expect(scratchPasses.get(source as HTMLCanvasElement)).toEqual([{ alpha: grainOpacity, operation: 'soft-light' }]);
        } else {
          expect(source).toBe(image);
        }
        expect(raw.save).toHaveBeenCalledTimes(1);
        expect(raw.restore).toHaveBeenCalledTimes(1);
      },
    ));
  });

  it('rejects invalid bounds, draws nothing for an empty box, and restores even when drawing throws', () => {
    const badBoundsArb = fc.record({ field: fc.constantFrom<keyof Bounds>('x', 'y', 'width', 'height'), value: fc.constantFrom(Number.NaN, Infinity, -Infinity, -1, -0.5) })
      .filter(({ field, value }) => Number.isFinite(value) ? field === 'width' || field === 'height' : true);
    const boundsArb = fc.record({ height: fc.integer({ max: 900, min: 0 }), width: fc.integer({ max: 900, min: 0 }), x: fc.integer({ max: 99, min: -99 }), y: fc.integer({ max: 99, min: -99 }) });
    fc.assert(fc.property(boundsArb, badBoundsArb, fc.boolean(), (bounds: Bounds, { field, value }, throwing) => {
      const bad = destination();
      expect(() => presentation.drawShaderFramePresentation(bad.context, sourceImage(false), undefined, { ...bounds, [field]: value })).toThrow(RangeError);
      expect(bad.raw.save).not.toHaveBeenCalled();
      expect(bad.draws).toEqual([]);

      const target = destination();
      const failure = new Error('Draw failed.');
      if (throwing) target.raw.drawImage.mockImplementation(() => { throw failure; });
      const draw = () => presentation.drawShaderFramePresentation(target.context, sourceImage(false), { filter: 'contrast(1.2)' }, bounds);
      if (bounds.width === 0 || bounds.height === 0) {
        draw();
        expect(target.raw.save).not.toHaveBeenCalled();
        expect(target.raw.drawImage).not.toHaveBeenCalled();
        return;
      }
      if (throwing) expect(draw).toThrow(failure);
      else draw();
      expect(target.raw.save).toHaveBeenCalledTimes(1);
      expect(target.raw.restore).toHaveBeenCalledTimes(1);
    }));
  });
});
