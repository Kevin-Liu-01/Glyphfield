// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';

import { canvasImageViewportKey, svgAtCanvasViewport } from '../canvasSvgViewport';
import { fc } from './property';

const numberText = fc.oneof(fc.integer({ max: 2_000, min: -200 }).map(String), fc.double({ max: 2_000, min: -200, noDefaultInfinity: true, noNaN: true }).map((value) => value.toFixed(2)));
const positiveText = fc.oneof(fc.integer({ max: 2_000, min: 1 }).map(String), fc.double({ max: 2_000, min: 0.5, noDefaultInfinity: true, noNaN: true }).map((value) => value.toFixed(3)));
const colorText = fc.constantFrom('white', 'black', '#ff3366', 'currentColor', 'url(#paint)');

/** Artwork that must survive the round trip: shapes, groups, masks, gradients, text with entities. */
const childArb = fc.oneof(
  fc.tuple(numberText, numberText, positiveText, positiveText, colorText).map(([x, y, width, height, fill]) => `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}"/>`),
  fc.tuple(positiveText, positiveText).map(([width, height]) => `<path d="M0 0h${width}v${height}H0z" mask="url(#cut)"/>`),
  fc.tuple(numberText, numberText, positiveText).map(([x, y, radius]) => `<g transform="translate(${x} ${y})" opacity=".5"><circle r="${radius}"/></g>`),
  fc.tuple(positiveText, positiveText).map(([width, height]) => `<defs><mask id="cut"><rect width="${width}" height="${height}" fill="white"/></mask><linearGradient id="paint"><stop offset="0" stop-color="#000"/></linearGradient></defs>`),
  fc.constantFrom('<text x="4" y="12">Brand &amp; mark</text>', '<!-- authored note -->', '<title>Logo</title>'),
);

const svgArb = fc.record({
  children: fc.array(childArb, { maxLength: 4 }),
  data: fc.option(fc.constantFrom('true', 'logo', 'a b'), { nil: undefined }),
  height: fc.option(fc.oneof(positiveText, positiveText.map((value) => `${value}px`), fc.constant('100%')), { nil: undefined }),
  preserveAspectRatio: fc.option(fc.constantFrom('none', 'xMidYMid meet', 'xMaxYMin meet', 'xMinYMax slice', 'xMidYMid slice'), { nil: undefined }),
  viewBox: fc.option(
    fc.tuple(numberText, numberText, positiveText, positiveText, fc.constantFrom(' ', ', ', ',')).map(([x, y, width, height, gap]) => [x, y, width, height].join(gap)),
    { nil: undefined },
  ),
  width: fc.option(fc.oneof(positiveText, positiveText.map((value) => `${value}px`), fc.constant('100%')), { nil: undefined }),
}).map((svg) => {
  const attributes = [
    'xmlns="http://www.w3.org/2000/svg"',
    svg.width === undefined ? '' : `width="${svg.width}"`,
    svg.height === undefined ? '' : `height="${svg.height}"`,
    svg.viewBox === undefined ? '' : `viewBox="${svg.viewBox}"`,
    svg.preserveAspectRatio === undefined ? '' : `preserveAspectRatio="${svg.preserveAspectRatio}"`,
    svg.data === undefined ? '' : `data-original="${svg.data}"`,
  ].filter(Boolean).join(' ');
  return { hasViewBox: svg.viewBox !== undefined, source: `<svg ${attributes}>${svg.children.join('')}</svg>` };
});

const viewportArb = fc.oneof(fc.integer({ max: 4_000, min: 1 }), fc.double({ max: 10_000, min: 0.001, noDefaultInfinity: true, noNaN: true }));

function parseRoot(source: string): Element {
  return new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
}

function attributesWithout(root: Element, ...names: string[]): Record<string, string> {
  return Object.fromEntries([...root.attributes].filter(({ name }) => !names.includes(name)).map(({ name, value }) => [name, value]));
}

function serializedChildren(root: Element): string[] {
  const serializer = new XMLSerializer();
  return [...root.childNodes].map((node) => serializer.serializeToString(node));
}

describe('bug 84b89d2-c: SVG assets rasterize at the layer viewport, not their intrinsic size', () => {
  it('sets the root viewport to the layer box and keeps viewBox, alignment, attributes and artwork', () => {
    fc.assert(fc.property(svgArb.filter(({ hasViewBox }) => hasViewBox), viewportArb, viewportArb, ({ source }, width, height) => {
      const before = parseRoot(source);
      const after = parseRoot(svgAtCanvasViewport(source, width, height));
      expect(after.localName).toBe('svg');
      expect(after.getAttribute('width')).toBe(String(width));
      expect(after.getAttribute('height')).toBe(String(height));
      expect(after.getAttribute('viewBox')).toBe(before.getAttribute('viewBox'));
      expect(after.getAttribute('preserveAspectRatio')).toBe(before.getAttribute('preserveAspectRatio'));
      expect(attributesWithout(after, 'width', 'height')).toEqual(attributesWithout(before, 'width', 'height'));
      expect(serializedChildren(after)).toEqual(serializedChildren(before));
    }));
  });

  it('returns an SVG without a viewBox unchanged', () => {
    fc.assert(fc.property(svgArb.filter(({ hasViewBox }) => !hasViewBox), viewportArb, viewportArb, ({ source }, width, height) => {
      expect(svgAtCanvasViewport(source, width, height)).toBe(source);
    }));
  });

  it('rejects non-positive or non-finite viewports and non-SVG documents', () => {
    const badSize = fc.constantFrom(0, -1, -0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
    fc.assert(fc.property(svgArb, viewportArb, badSize, fc.boolean(), ({ source }, good, bad, badWidth) => {
      expect(() => svgAtCanvasViewport(source, badWidth ? bad : good, badWidth ? good : bad)).toThrow(RangeError);
    }));
    const notSvg = fc.constantFrom('<html/>', '<g xmlns="http://www.w3.org/2000/svg"/>', '<div xmlns="http://www.w3.org/1999/xhtml"><svg/></div>', '<image/>');
    fc.assert(fc.property(notSvg, viewportArb, viewportArb, (source, width, height) => {
      expect(() => svgAtCanvasViewport(source, width, height)).toThrow(TypeError);
    }));
  });

  it('gives every (source, width, height) its own prepared-image key', () => {
    const sourceArb = fc.constantFrom('blob:asset', 'blob:replacement', 'data:image/svg+xml,<svg/>', 'a","b', '["x",1]', '');
    const sizeArb = fc.constantFrom(1, 2, 40, 80, 146.88, 0.5);
    const tripleArb = fc.tuple(sourceArb, sizeArb, sizeArb);
    fc.assert(fc.property(tripleArb, tripleArb, ([sourceA, widthA, heightA], [sourceB, widthB, heightB]) => {
      const same = sourceA === sourceB && widthA === widthB && heightA === heightB;
      expect(canvasImageViewportKey(sourceA, widthA, heightA) === canvasImageViewportKey(sourceB, widthB, heightB)).toBe(same);
    }));
  });
});
