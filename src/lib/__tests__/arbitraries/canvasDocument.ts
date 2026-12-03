import {
  createEmbeddedCanvasAsset,
  type CanvasAsset,
  type CanvasAssetKind,
  type CanvasBounds,
  type CanvasDocument,
  type CanvasElement,
  type CanvasElementKind,
  type CanvasJsonObject,
  type CanvasPage,
} from '../../canvasDocument';
import { fc } from '../property';
import { finiteCoord } from './geometry';

const ELEMENT_KINDS: CanvasElementKind[] = ['component', 'effect', 'frame', 'gradient', 'group', 'image', 'line', 'logo', 'shader', 'shape', 'text', 'texture', 'video'];
const ASSET_KINDS: CanvasAssetKind[] = ['binary', 'font', 'image', 'video'];
const BLEND_MODES = ['color', 'difference', 'multiply', 'normal', 'overlay', 'screen'] as const;
const ANCHORS = ['bottom', 'center', 'left', 'right', 'scale', 'stretch', 'top'] as const;
const CAPABILITIES = ['animation', 'assets', 'comments', 'constraints', 'guides', 'history', 'layers', 'pages', 'speaker-notes', 'text', 'video'] as const;

/** JSON values as a parsed source holds them: no -0, which JSON writes as 0. */
export const jsonObjectArb: fc.Arbitrary<CanvasJsonObject> = fc
  .dictionary(fc.string({ maxLength: 6 }), fc.jsonValue({ maxDepth: 2 }), { maxKeys: 4 })
  .map((value) => JSON.parse(JSON.stringify(value)) as CanvasJsonObject);

/** Ids drawn from a small pool so collisions and reorders are common. */
export function idArb(prefix: string, { prototypeNames = false } = {}): fc.Arbitrary<string> {
  const plain = fc.integer({ max: 40, min: 0 }).map((n) => `${prefix}${n}`);
  return prototypeNames ? fc.oneof(plain, fc.constantFrom(...Object.getOwnPropertyNames(Object.prototype))) : plain;
}

export const canvasBoundsArb: fc.Arbitrary<CanvasBounds> = fc.record({
  height: fc.double({ max: 4_000, min: 0, noNaN: true }),
  rotation: fc.double({ max: 180, min: -180, noNaN: true }),
  width: fc.double({ max: 4_000, min: 0, noNaN: true }),
  x: finiteCoord,
  y: finiteCoord,
});

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

export function canvasAssetArb(id: string): fc.Arbitrary<CanvasAsset> {
  return fc.record({
    bytes: fc.uint8Array({ maxLength: 24 }),
    kind: fc.constantFrom(...ASSET_KINDS),
    mime: fc.constantFrom('image/png', 'image/svg+xml', 'font/woff2', 'video/mp4'),
    name: fc.string({ maxLength: 12 }),
  }).map(({ bytes, kind, mime, name }) => createEmbeddedCanvasAsset({ id, kind, name, source: `data:${mime};base64,${base64(bytes)}` }));
}

export function canvasElementArb(id: string, assetIds: readonly string[]): fc.Arbitrary<CanvasElement> {
  const assetRef = assetIds.length ? fc.option(fc.constantFrom(...assetIds), { nil: undefined }) : fc.constant(undefined);
  const textStyle = assetIds.length
    ? fc.option(fc.record({
      align: fc.constantFrom('center' as const, 'justify' as const, 'left' as const, 'right' as const),
      casing: fc.constantFrom('lowercase' as const, 'none' as const, 'uppercase' as const),
      color: fc.constantFrom('#000000', '#FFFFFF', '#7B5CF5'),
      fontFamily: fc.constantFrom('Inter', 'Katagami Sans'),
      fontId: fc.constantFrom(...assetIds),
      fontSize: fc.double({ max: 400, min: 1, noNaN: true }),
      fontWeight: fc.integer({ max: 900, min: 100 }),
      letterSpacing: fc.double({ max: 1, min: -1, noNaN: true }),
      lineHeight: fc.double({ max: 3, min: 0.5, noNaN: true }),
      tokenBound: fc.boolean(),
    }), { nil: undefined })
    : fc.constant(undefined);
  return fc.record({
    assetId: assetRef,
    bounds: canvasBoundsArb,
    constraints: fc.record({
      anchors: fc.uniqueArray(fc.constantFrom(...ANCHORS), { maxLength: 3 }),
      lockAspectRatio: fc.boolean(),
      lockDimensions: fc.boolean(),
      lockPosition: fc.boolean(),
      lockRotation: fc.boolean(),
    }),
    content: fc.option(fc.string({ maxLength: 40 }), { nil: undefined }),
    data: jsonObjectArb,
    hidden: fc.boolean(),
    kind: fc.constantFrom(...ELEMENT_KINDS),
    locked: fc.boolean(),
    name: fc.string({ maxLength: 12 }),
    style: fc.record({
      blendMode: fc.constantFrom(...BLEND_MODES),
      borderRadius: fc.double({ max: 100, min: 0, noNaN: true }),
      borderWidth: fc.double({ max: 20, min: 0, noNaN: true }),
      opacity: fc.double({ max: 1, min: 0, noNaN: true }),
      shadowBlur: fc.double({ max: 100, min: 0, noNaN: true }),
      shadowOffsetX: fc.double({ max: 50, min: -50, noNaN: true }),
      shadowOffsetY: fc.double({ max: 50, min: -50, noNaN: true }),
    }),
    textStyle,
  }).map((element) => ({ ...element, children: [], id }));
}

/** Splits element ids into disjoint, ordered page lists (an element sits on at most one page). */
function pagesArb(pageIds: readonly string[], elementIds: readonly string[]): fc.Arbitrary<CanvasPage[]> {
  return fc.tuple(
    fc.array(fc.nat({ max: Math.max(0, pageIds.length - 1) }), { maxLength: elementIds.length, minLength: elementIds.length }),
    fc.shuffledSubarray([...elementIds], { maxLength: elementIds.length, minLength: elementIds.length }),
    fc.array(fc.record({
      background: fc.constantFrom('#FFFFFF', '#000000', 'transparent'),
      height: fc.integer({ max: 4096, min: 1 }),
      name: fc.string({ maxLength: 8 }),
      width: fc.integer({ max: 4096, min: 1 }),
    }), { maxLength: pageIds.length, minLength: pageIds.length })
  ).map(([owners, order, shapes]) => pageIds.map((id, index) => ({
    ...shapes[index]!,
    bleed: 0,
    elementIds: order.filter((elementId) => owners[elementIds.indexOf(elementId)] === index),
    id,
    notes: '',
    safeArea: 0,
  })));
}

/**
 * A valid schema 2 document: unique keyed records, every reference resolved,
 * every asset embedded, so `serializeCanvasDocument` accepts it as portable.
 */
export const canvasDocumentArb: fc.Arbitrary<CanvasDocument> = fc
  .record({
    assetIds: fc.uniqueArray(idArb('asset-'), { maxLength: 3 }),
    elementIds: fc.uniqueArray(idArb('element-'), { maxLength: 6 }),
    pageIds: fc.uniqueArray(idArb('page-'), { maxLength: 3, minLength: 1 }),
  })
  .chain(({ assetIds, elementIds, pageIds }) => fc.record({
    assets: fc.tuple(...assetIds.map((id) => canvasAssetArb(id))),
    brandId: fc.string({ maxLength: 8 }),
    capabilities: fc.uniqueArray(fc.constantFrom(...CAPABILITIES), { maxLength: 4 }),
    elements: fc.tuple(...elementIds.map((id) => canvasElementArb(id, assetIds))),
    guides: fc.array(fc.record({ axis: fc.constantFrom('x' as const, 'y' as const), id: idArb('guide-'), locked: fc.boolean(), position: finiteCoord }), { maxLength: 2 }),
    id: idArb('doc-'),
    metadata: jsonObjectArb,
    pageOrder: fc.shuffledSubarray([...pageIds], { maxLength: pageIds.length, minLength: pageIds.length }),
    pages: pagesArb(pageIds, elementIds),
    revision: fc.integer({ max: 2 ** 31, min: 1 }),
    title: fc.string({ maxLength: 16 }),
  }))
  .map(({ assets, elements, pageOrder, pages, ...rest }) => ({
    ...rest,
    assets: Object.fromEntries(assets.map((asset) => [asset.id, asset])),
    createdAt: '2026-12-03T00:00:00.000Z',
    elements: Object.fromEntries(elements.map((element) => [element.id, element])),
    pageIds: pageOrder,
    pages: Object.fromEntries(pages.map((page) => [page.id, page])),
    schemaVersion: 2,
    updatedAt: '2026-12-03T00:00:00.000Z',
  }));
