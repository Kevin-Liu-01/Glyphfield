// @vitest-environment happy-dom

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { applyShaderNumericFilter, shaderNumericFilterSteps } from '../shaderNumericFilter';
import { fc } from './property';

type Step = { amount: number; kind: 'brightness' | 'contrast' | 'saturate' };

/** An authored amount as Paper writes it: `2`, `0.85`, `.5`, `1.0`. */
const amountTextArb = fc.oneof(
  fc.tuple(fc.integer({ max: 3, min: 0 }), fc.option(fc.integer({ max: 999, min: 0 }), { nil: undefined }))
    .map(([whole, fraction]) => (fraction === undefined ? String(whole) : `${whole}.${String(fraction).padStart(3, '0').replace(/0+$/, '') || '0'}`)),
  fc.integer({ max: 99, min: 1 }).map((fraction) => `.${fraction}`),
  fc.constantFrom('1', '1.0', '1.000', '0', '2', '.5'),
);

const filterArb = fc.oneof(
  { arbitrary: fc.array(fc.tuple(fc.constantFrom('brightness', 'contrast', 'saturate') as fc.Arbitrary<Step['kind']>, amountTextArb), { maxLength: 3, minLength: 1 })
    .chain((steps) => fc.array(fc.constantFrom(' ', '  ', '\t', '\n'), { maxLength: steps.length - 1, minLength: steps.length - 1 })
      .map((gaps) => ({
        steps: steps.map(([kind, amount]) => ({ amount: Number(amount), kind })),
        text: steps.map(([kind, amount], index) => `${kind}(${amount})${gaps[index] ?? ''}`).join(''),
      }))),
  weight: 9 },
  { arbitrary: fc.constant({ steps: [] as Step[], text: 'none' }), weight: 1 },
);

const pixelsArb = fc.array(fc.tuple(fc.nat({ max: 255 }), fc.nat({ max: 255 }), fc.nat({ max: 255 }), fc.nat({ max: 255 })), { maxLength: 12, minLength: 1 })
  .map((pixels) => Uint8ClampedArray.from(pixels.flat()));

/** CSS Filter Effects 1, on unpremultiplied 8-bit sRGB, stored (clamped) after every function. */
function cssFilter(input: Uint8ClampedArray, steps: readonly Step[]): Uint8ClampedArray {
  const pixels = Uint8ClampedArray.from(input);
  for (const { amount, kind } of steps) {
    for (let index = 0; index < pixels.length; index += 4) {
      const [red, green, blue] = [pixels[index]!, pixels[index + 1]!, pixels[index + 2]!];
      // saturate: the feColorMatrix saturate matrix, written as luminance plus scaled chroma.
      const gray = 0.213 * red + 0.715 * green + 0.072 * blue;
      const channel = (value: number) => (kind === 'brightness' ? value * amount
        : kind === 'contrast' ? (value - 127.5) * amount + 127.5
          : gray + (value - gray) * amount);
      pixels[index] = channel(red);
      pixels[index + 1] = channel(green);
      pixels[index + 2] = channel(blue);
    }
  }
  return pixels;
}

// ---------------------------------------------------------------------------
// A canvas world with real pixels whose 2D contexts ignore `filter`, like WebKit.
// ---------------------------------------------------------------------------

const buffers = new WeakMap<object, Uint8ClampedArray>();

function bufferOf(canvas: { height: number; width: number }): Uint8ClampedArray {
  let pixels = buffers.get(canvas);
  if (!pixels || pixels.length !== canvas.width * canvas.height * 4) {
    pixels = new Uint8ClampedArray(canvas.width * canvas.height * 4);
    buffers.set(canvas, pixels);
  }
  return pixels;
}

function pixelContext(canvas: HTMLCanvasElement) {
  return {
    canvas,
    clearRect: () => bufferOf(canvas).fill(0),
    drawImage: (source: HTMLCanvasElement, x: number, y: number, width: number, height: number) => {
      const target = bufferOf(canvas);
      const from = bufferOf(source);
      for (let row = 0; row < height; row += 1) {
        for (let column = 0; column < width; column += 1) {
          const sourceColumn = Math.floor(column * source.width / width);
          const sourceRow = Math.floor(row * source.height / height);
          const at = ((y + row) * canvas.width + x + column) * 4;
          target.set(from.subarray((sourceRow * source.width + sourceColumn) * 4, (sourceRow * source.width + sourceColumn) * 4 + 4), at);
        }
      }
    },
    fillRect: function (this: { fillStyle: string }, x: number, y: number, width: number, height: number) {
      const [red, green, blue] = [1, 3, 5].map((offset) => Number.parseInt(this.fillStyle.slice(offset, offset + 2), 16));
      const target = bufferOf(canvas);
      for (let row = y; row < y + height; row += 1) {
        for (let column = x; column < x + width; column += 1) target.set([red!, green!, blue!, 255], (row * canvas.width + column) * 4);
      }
    },
    fillStyle: '#000000',
    filter: 'none', // Accepted and ignored.
    getImageData: (x: number, y: number, width: number, height: number) => {
      expect([x, y, width, height]).toEqual([0, 0, canvas.width, canvas.height]);
      return { data: Uint8ClampedArray.from(bufferOf(canvas)), height, width };
    },
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    putImageData: (image: { data: Uint8ClampedArray }) => bufferOf(canvas).set(image.data),
    setTransform: () => undefined,
  };
}

describe('bug dbc5ed8-j: numeric shader filters apply where ctx.filter is a no-op', () => {
  let presentation: typeof import('../shaderFramePresentation');
  const contexts = new WeakMap<HTMLCanvasElement, ReturnType<typeof pixelContext>>();

  beforeAll(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let context = contexts.get(this);
      if (!context) {
        context = pixelContext(this);
        contexts.set(this, context);
      }
      return context as unknown as CanvasRenderingContext2D;
    });
    // supportsCanvasFilters caches its probe result per module instance.
    vi.resetModules();
    presentation = await import('../shaderFramePresentation');
  });

  afterAll(() => vi.restoreAllMocks());

  it('applyShaderNumericFilter equals the clamped per-step CSS math, leaves alpha alone, and skips identity steps', () => {
    fc.assert(fc.property(pixelsArb, filterArb, (input, { steps, text }) => {
      expect(shaderNumericFilterSteps(text)).toEqual(steps.filter(({ amount }) => amount !== 1));
      const pixels = Uint8ClampedArray.from(input);
      applyShaderNumericFilter(pixels, text);
      expect([...pixels]).toEqual([...cssFilter(input, steps)]);
      for (let index = 3; index < pixels.length; index += 4) expect(pixels[index]).toBe(input[index]);
      if (steps.every(({ amount }) => amount === 1)) expect([...pixels]).toEqual([...input]);
    }), { numRuns: 200 });
  });

  it('drawShaderFramePresentation paints the filtered pixels on a context that ignores filter', () => {
    const frameArb = fc.record({
      height: fc.integer({ max: 3, min: 1 }),
      width: fc.integer({ max: 4, min: 1 }),
      x: fc.integer({ max: 50, min: -50 }),
      y: fc.integer({ max: 50, min: -50 }),
    }).chain((frame) => fc.record({
      frame: fc.constant(frame),
      pixels: fc.array(fc.nat({ max: 255 }), { maxLength: frame.width * frame.height * 4, minLength: frame.width * frame.height * 4 })
        .map((values) => Uint8ClampedArray.from(values)),
    }));
    fc.assert(fc.property(frameArb, filterArb, ({ frame, pixels }, { steps, text }) => {
      const image = document.createElement('canvas');
      image.width = frame.width;
      image.height = frame.height;
      bufferOf(image).set(pixels);
      const painted: Array<{ filter: string; pixels: Uint8ClampedArray; rect: number[] }> = [];
      const destination = {
        drawImage(source: HTMLCanvasElement, ...rect: number[]) {
          painted.push({ filter: this.filter, pixels: Uint8ClampedArray.from(bufferOf(source)), rect });
        },
        filter: 'none',
        globalAlpha: 0.7,
        restore: () => undefined,
        save: () => undefined,
      };
      presentation.drawShaderFramePresentation(destination as unknown as CanvasRenderingContext2D, image, { filter: text }, { height: frame.height, width: frame.width, x: frame.x, y: frame.y });

      expect(painted).toHaveLength(1);
      expect(painted[0]!.rect).toEqual([frame.x, frame.y, frame.width, frame.height]);
      // The destination ignores `filter`, so what it shows is exactly the source it was handed.
      expect([...painted[0]!.pixels]).toEqual([...cssFilter(pixels, steps)]);
      expect(bufferOf(image)).toEqual(pixels);
      expect(destination.globalAlpha).toBe(0.7);
    }), { numRuns: 100 });
  });
});
