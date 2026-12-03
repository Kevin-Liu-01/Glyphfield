// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';

import { domToSvg } from '../domRaster';
import { fc } from './property';

type Fit = 'contain' | 'cover' | 'fill' | undefined;
type ImageSpec = { fit: Fit; height: number; position: [string, string] | undefined; width: number };
type Tree = Array<{ image: ImageSpec } | { children: Tree }>;

// Computed object-position is a horizontal then a vertical offset: keywords or percentages.
const horizontalArb = fc.oneof(fc.constantFrom('left', 'center', 'right'), fc.integer({ max: 100, min: 0 }).map((value) => `${value}%`), fc.double({ max: 100, min: 0, noNaN: true }).map((value) => `${value.toFixed(1)}%`));
const verticalArb = fc.oneof(fc.constantFrom('top', 'center', 'bottom'), fc.integer({ max: 100, min: 0 }).map((value) => `${value}%`), fc.double({ max: 100, min: 0, noNaN: true }).map((value) => `${value.toFixed(1)}%`));

const imageArb: fc.Arbitrary<ImageSpec> = fc.record({
  fit: fc.constantFrom<Fit>('contain', 'cover', 'fill', undefined),
  // Safari dropped images from about 400 px up; cover both sides of that.
  height: fc.integer({ max: 900, min: 1 }),
  position: fc.option(fc.tuple(horizontalArb, verticalArb), { nil: undefined }),
  width: fc.integer({ max: 900, min: 1 }),
});

const { tree: treeArb } = fc.letrec<{ tree: Tree; node: Tree[number] }>((tie) => ({
  node: fc.oneof(
    { arbitrary: imageArb.map((image) => ({ image })), weight: 3 },
    { arbitrary: tie('tree').map((children) => ({ children })), weight: 1 },
  ),
  tree: fc.array(tie('node'), { depthIdentifier: 'dom', maxLength: 3, minLength: 1 }),
}));

function images(tree: Tree): ImageSpec[] {
  return tree.flatMap((node) => ('image' in node ? [node.image] : images(node.children)));
}

function percent(value: string, start: string, end: string): number {
  return value === start ? 0 : value === end ? 100 : value === 'center' ? 50 : Number.parseFloat(value);
}

function align(value: number): string {
  return value <= 25 ? 'Min' : value >= 75 ? 'Max' : 'Mid';
}

function expectedAspect({ fit, position }: ImageSpec): string {
  if (fit === undefined || fit === 'fill') return 'none';
  const [x, y] = position ?? ['50%', '50%'];
  return `x${align(percent(x, 'left', 'right'))}Y${align(percent(y, 'top', 'bottom'))} ${fit === 'cover' ? 'slice' : 'meet'}`;
}

function build(tree: Tree, parent: HTMLElement, sources: string[]) {
  for (const node of tree) {
    if ('children' in node) {
      const group = document.createElement('div');
      parent.append(group);
      build(node.children, group, sources);
      continue;
    }
    const { fit, height, position, width } = node.image;
    const image = document.createElement('img');
    // Distinct inline sources: embedImages leaves data: URLs alone, so each must come back verbatim.
    const source = `data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20id%3D%22i${sources.length}%22%2F%3E`;
    sources.push(source);
    image.setAttribute('alt', '');
    image.setAttribute('src', source);
    image.setAttribute('style', `width:${width}px;height:${height}px;${fit ? `object-fit:${fit};` : ''}${position ? `object-position:${position.join(' ')};` : ''}`);
    parent.append(image);
  }
}

describe('bug b2e8d72: brand element PNGs draw every <img> as an SVG <image>', () => {
  it('replaces each img by one <image href=src> whose preserveAspectRatio follows object-fit and object-position', async () => {
    await fc.assert(fc.asyncProperty(treeArb, async (tree) => {
      const root = document.createElement('div');
      const sources: string[] = [];
      build(tree, root, sources);
      document.body.append(root);
      let svg: string;
      try {
        svg = await domToSvg(root, { height: 640, width: 640 });
      } finally {
        root.remove();
      }
      expect(svg).not.toMatch(/<img\b/);
      const markup = [...svg.matchAll(/<image\b[^>]*>/g)].map(([tag]) => tag);
      const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
      expect(markup.map((tag) => attribute(tag, 'href'))).toEqual(sources);
      expect(markup.map((tag) => attribute(tag, 'preserveAspectRatio'))).toEqual(images(tree).map(expectedAspect));
    }), { numRuns: 40 });
  });
});
