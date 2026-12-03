// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createContainedLayer, paintDesignLabTextLayer } from '@/components/ShaderLabStudio';
import { createBrandIdentity } from '@/lib/brandIdentity';
import { resolveDesignLabFontSize } from '@/lib/designLabTypography';
import { previewContainedImageBounds } from '@/lib/imagePlacement';
import { fc } from './property';

// happy-dom has no layout engine; the painter's font size does not depend on line layout.
vi.mock('@/lib/canvasTextLayout', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/canvasTextLayout')>(),
  layoutNativeCanvasText: ({ fontSize, lineHeight }: { fontSize: number; lineHeight: number }) => ({
    height: fontSize * lineHeight,
    lines: [{ baseline: fontSize * 0.8, value: 'AB', width: 110, x: 0 }],
    offsetY: 0,
  }),
}));

afterEach(() => vi.restoreAllMocks());

function relativeClose(actual: number, expected: number, tolerance = 1e-9) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance * Math.max(1, Math.abs(expected)));
}

// ---------------------------------------------------------------------------
// bug 84b89d2-b
// ---------------------------------------------------------------------------

describe('bug 84b89d2-b: image and logo export fit the authored box, not its rounded buffer', () => {
  it('the painted rect, mapped back to the authored box, is the preview contain rect', () => {
    // Fractional and tiny boxes, where rounding the backing buffer changes its proportions.
    const boxSide = fc.oneof(
      fc.double({ max: 4, min: 0.05, noDefaultInfinity: true, noNaN: true }),
      fc.double({ max: 3_000, min: 0.05, noDefaultInfinity: true, noNaN: true }),
      fc.integer({ max: 3_000, min: 1 }),
    );
    const intrinsicSide = fc.integer({ max: 4_000, min: 1 });
    fc.assert(fc.property(boxSide, boxSide, intrinsicSide, intrinsicSide, (width, height, imageWidth, imageHeight) => {
      let scaleX = 1;
      let scaleY = 1;
      const painted: Array<{ height: number; width: number; x: number; y: number }> = [];
      const context = {
        drawImage: (_source: CanvasImageSource, x: number, y: number, drawWidth: number, drawHeight: number) => {
          painted.push({ height: drawHeight * scaleY, width: drawWidth * scaleX, x: x * scaleX, y: y * scaleY });
        },
        scale: (x: number, y: number) => { scaleX *= x; scaleY *= y; },
      };
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
      const image = { naturalHeight: imageHeight, naturalWidth: imageWidth } as HTMLImageElement;
      const buffer = createContainedLayer(image, width, height);

      expect(painted).toHaveLength(1);
      // The compositor draws the integer buffer into the authored box: map buffer pixels back.
      const mapX = width / buffer.width;
      const mapY = height / buffer.height;
      const final = { height: painted[0]!.height * mapY, width: painted[0]!.width * mapX, x: painted[0]!.x * mapX, y: painted[0]!.y * mapY };
      const expected = previewContainedImageBounds({ boxHeight: height, boxWidth: width, imageHeight, imageWidth });
      relativeClose(final.x, expected.x);
      relativeClose(final.y, expected.y);
      relativeClose(final.width, expected.width);
      relativeClose(final.height, expected.height);
      relativeClose(final.width / final.height, imageWidth / imageHeight);
    }));
  });
});

// ---------------------------------------------------------------------------
// bug 9a2eb9a-a
// ---------------------------------------------------------------------------

const identity = createBrandIdentity('Property export');

function recordingContext() {
  const fonts: string[] = [];
  let font = '10px sans-serif';
  const context = {
    clearRect: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    fillStyle: '#000000',
    fillText: vi.fn(),
    get font() { return font; },
    set font(value: string) { font = value; fonts.push(value); },
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    letterSpacing: '0px',
    lineJoin: 'miter',
    lineWidth: 1,
    measureText: vi.fn((text: string) => ({ fontBoundingBoxAscent: 80, fontBoundingBoxDescent: 20, width: text.length * 55 })),
    restore: vi.fn(),
    save: vi.fn(),
    scale: vi.fn(),
    setTransform: vi.fn(),
    strokeStyle: '#000000',
    strokeText: vi.fn(),
    textAlign: 'start',
    textBaseline: 'alphabetic',
  };
  return { context: context as unknown as CanvasRenderingContext2D, fonts };
}

const textCaseArb = fc.record({
  // Canvas (artboard) and output sizes vary independently: the output need not share the canvas proportions.
  canvasHeight: fc.integer({ max: 4_000, min: 100 }),
  canvasWidth: fc.integer({ max: 4_000, min: 100 }),
  fontSize: fc.option(fc.double({ max: 400, min: 1, noDefaultInfinity: true, noNaN: true }), { nil: undefined }),
  height: fc.integer({ max: 4_000, min: 50 }),
  scale: fc.double({ max: 3, min: 0.02, noDefaultInfinity: true, noNaN: true }),
  width: fc.integer({ max: 4_000, min: 50 }),
});

describe('bug 9a2eb9a-a: exported text keeps the canvas font size', () => {
  it('writes resolveDesignLabFontSize(layer, canvasHeight) · width / canvasWidth px to context.font, whatever the output height', () => {
    fc.assert(fc.property(textCaseArb, ({ canvasHeight, canvasWidth, fontSize, height, scale, width }) => {
      const layer = {
        align: 'left' as const,
        id: 'text-property' as const,
        lineHeight: 1.2,
        name: 'Headline',
        tracking: 0,
        transform: { scale, x: 0, y: 0 },
        value: 'AB',
        visible: true,
        weight: 500,
        wrap: 'nowrap' as const,
        ...(fontSize === undefined ? {} : { fontSize }),
      };
      const { context, fonts } = recordingContext();
      paintDesignLabTextLayer({
        box: { height: 120, width: 400, x: 10, y: 20 },
        canvasHeight,
        canvasWidth,
        context,
        height,
        identity,
        layer,
        paintShaderApplication: vi.fn(),
        textEffectScratch: {
          fill: { getContext: () => context } as unknown as HTMLCanvasElement,
          mask: { getContext: () => context } as unknown as HTMLCanvasElement,
          shadow: { getContext: () => context } as unknown as HTMLCanvasElement,
        },
        width,
      });

      expect(fonts.length).toBeGreaterThan(0);
      const expected = resolveDesignLabFontSize(layer, canvasHeight) * width / canvasWidth;
      for (const written of fonts) {
        const size = /\s([\d.e+-]+)px\s/.exec(written)?.[1];
        expect(size, written).toBeDefined();
        relativeClose(Number(size), expected, 1e-12);
      }
    }));
  });
});
