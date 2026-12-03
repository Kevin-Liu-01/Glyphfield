import { reconcileDesignLabLayerOrder, type DesignLabDocumentInput } from '../../designLabDocument';
import { fc } from '../property';
import { layerTransformArb } from './geometry';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const SVG = 'data:image/svg+xml;base64,PHN2Zy8+';

const opacity = fc.double({ max: 1, min: 0, noNaN: true });
const name = fc.string({ maxLength: 10 });
const locked = fc.option(fc.constant(true), { nil: undefined });

/** Zooms whose reciprocal round trips exactly; DL-05 tracks the others. */
export const exactZoomArb = fc.constantFrom(1, 1.25, 1.5, 2, 2.5, 3, 4);

function idsArb(prefix: string) {
  return fc.uniqueArray(fc.integer({ max: 30, min: 0 }), { maxLength: 3 }).map((ns) => ns.map((n) => `${prefix}${n}`));
}

export const designLabLayersArb = fc
  .record({ assets: idsArb('asset-'), effects: idsArb('effect-'), logos: idsArb('logo-'), shaders: idsArb('shader-'), text: idsArb('text-') })
  .chain((ids) => fc.record({
    assets: fc.tuple(...ids.assets.map((id, index) => fc.record({
      id: fc.constant(id),
      imageCrop: fc.option(fc.record({
        enabled: fc.boolean(),
        focalPointX: fc.double({ max: 1, min: 0, noNaN: true }),
        focalPointY: fc.double({ max: 1, min: 0, noNaN: true }),
        zoom: exactZoomArb,
      }), { nil: undefined }),
      libraryAssetId: fc.option(fc.constant(`library-${index}`), { nil: undefined }),
      locked,
      name,
      opacity,
      transform: layerTransformArb,
      url: fc.constant(PNG),
      visible: fc.boolean(),
    }, { requiredKeys: ['id', 'name', 'opacity', 'transform', 'url', 'visible'] }))),
    effectLayers: fc.tuple(...ids.effects.map((id) => fc.record({
      id: fc.constant(id),
      locked,
      name,
      opacity,
      settings: fc.record({ cellSize: fc.integer({ max: 8, min: 1 }), kind: fc.constantFrom('bayer', 'ascii', 'halftone', 'posterize') }),
      visible: fc.boolean(),
    }, { requiredKeys: ['id', 'name', 'opacity', 'settings', 'visible'] }))),
    logos: fc.tuple(...ids.logos.map((id) => fc.record({
      id: fc.constant(id),
      locked,
      name,
      opacity,
      transform: layerTransformArb,
      url: fc.constant(SVG),
      visible: fc.boolean(),
    }, { requiredKeys: ['id', 'name', 'opacity', 'transform', 'url', 'visible'] }))),
    shaderLayers: fc.tuple(...ids.shaders.map((id) => fc.record({
      blendMode: fc.constantFrom('multiply', 'normal', 'overlay', 'screen'),
      id: fc.constant(id),
      locked,
      materialId: fc.constantFrom('paper-gem-smoke', 'paper-grain-gradient', 'study-line-field'),
      name,
      opacity,
      settings: fc.record({ colorA: fc.constantFrom('#111216', '#7B5CF5') }),
      shaderSize: fc.double({ max: 1, min: 0.1, noNaN: true }),
      transform: layerTransformArb,
      visible: fc.boolean(),
    }, { requiredKeys: ['blendMode', 'id', 'materialId', 'name', 'opacity', 'settings', 'shaderSize', 'transform', 'visible'] }))),
    stored: fc.shuffledSubarray([...ids.shaders, ...ids.effects, ...ids.text, ...ids.logos, ...ids.assets, 'stale-1']),
    textLayers: fc.tuple(...ids.text.map((id) => fc.record({
      align: fc.constantFrom('left', 'center', 'right'),
      id: fc.constant(id),
      locked,
      name,
      opacity,
      transform: layerTransformArb,
      value: fc.string({ maxLength: 20 }),
      visible: fc.boolean(),
    }, { requiredKeys: ['align', 'id', 'name', 'opacity', 'transform', 'value', 'visible'] }))),
  }));

/** A Design Lab composition as ShaderLabStudio passes it: unique ids, a reconciled order. */
export const designLabInputArb: fc.Arbitrary<DesignLabDocumentInput> = designLabLayersArb.map(({ stored, ...layers }) => ({
  ...layers,
  backgroundColor: '#111216',
  brandId: 'gt',
  createdAt: '2026-12-03T00:00:00.000Z',
  exportSettings: { durationMs: 1600, fps: 15, width: 960 },
  groups: [],
  height: 540,
  id: 'gt:material:composition',
  layerOrder: reconcileDesignLabLayerOrder({
    assets: layers.assets.map(({ id }) => id),
    effects: layers.effectLayers.map(({ id }) => id),
    logos: layers.logos.map(({ id }) => id),
    shaders: layers.shaderLayers.map(({ id }) => id),
    stored,
    text: layers.textLayers.map(({ id }) => id),
  }),
  layerShaders: {},
  ratio: 'wide',
  revision: 1,
  shaderSequence: { targetLayerId: null },
  timeline: { frame: 0, paused: true, timeMs: 0 },
  title: 'Design Lab',
  updatedAt: '2026-12-03T00:00:00.000Z',
  width: 960,
}));
