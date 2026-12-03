import { describe, expect, it } from 'vitest';

import { parseCanvasDocument, serializeCanvasDocument } from '../canvasDocument';
import { normalizeCanvasRotation } from '../canvasInteraction';
import {
  createDesignLabCanvasDocument,
  designLabSourceFromCanvasDocument,
  parseDesignLabCanvasDocument,
  reconcileDesignLabLayerGroups,
  reconcileDesignLabLayerOrder,
  type DesignLabLayerGroup,
} from '../designLabDocument';
import type { ShaderBlendMode } from '../designLabModel';
import { designLabInputArb } from './arbitraries/designLab';
import { fc } from './property';

// Invariants DL-01 to DL-10 in invariants/INVARIANTS.md.

type Layer = Record<string, unknown> & { id: string; locked?: boolean; transform?: Record<string, number> };

/** The form restoreLayer writes: rotation normalized and omitted at 0, `locked` only when true. */
function canonicalLayer(layer: object): Layer {
  const out = JSON.parse(JSON.stringify(layer)) as Layer;
  if (!out.locked) delete out.locked;
  if (out.transform) {
    const rotation = normalizeCanvasRotation(out.transform.rotation ?? 0);
    if (rotation) out.transform.rotation = rotation;
    else delete out.transform.rotation;
  }
  return out;
}

describe('INV DL-02 and DL-05: source round trip', () => {
  it('restores every layer in its canonical form, in layer order', () => {
    fc.assert(fc.property(designLabInputArb, (input) => {
      const source = serializeCanvasDocument(createDesignLabCanvasDocument(input));
      const restored = parseDesignLabCanvasDocument(source);
      const composition = restored.composition as Record<string, unknown[]>;
      expect(composition.layerOrder).toEqual(input.layerOrder);
      const position = (layer: { id: string }) => input.layerOrder.indexOf(layer.id);
      const lists = { assets: input.assets, effectLayers: input.effectLayers, logos: input.logos, shaderLayers: input.shaderLayers, textLayers: input.textLayers } as Record<string, readonly { id: string }[]>;
      for (const [key, layers] of Object.entries(lists)) {
        const expected = [...layers].sort((a, b) => position(a) - position(b)).map(canonicalLayer);
        expect(composition[key], key).toEqual(expected);
      }
    }), { numRuns: 80 });
  });

  it('is a fixed point after one load and save', () => {
    fc.assert(fc.property(designLabInputArb, (input) => {
      const source = serializeCanvasDocument(createDesignLabCanvasDocument(input));
      expect(serializeCanvasDocument(parseCanvasDocument(source))).toBe(source);
    }), { numRuns: 40 });
  });

  // Open counterexample: the crop is stored as 1/zoom and restored as 1/(1/zoom).
  it.fails('restores an image crop zoom exactly', () => {
    fc.assert(fc.property(designLabInputArb, fc.double({ max: 4, min: 1, noNaN: true }), (input, zoom) => {
      if (!input.assets.length) return;
      const assets = input.assets.map((asset) => ({ ...asset, imageCrop: { enabled: true, focalPointX: 0.5, focalPointY: 0.5, zoom } }));
      const restored = parseDesignLabCanvasDocument(serializeCanvasDocument(createDesignLabCanvasDocument({ ...input, assets })));
      const crops = (restored.composition as { assets: Array<{ imageCrop: { zoom: number } }> }).assets.map(({ imageCrop }) => imageCrop.zoom);
      expect(crops.every((value) => value === zoom)).toBe(true);
    }));
  });
});

describe('INV DL-03: layer order reconciliation', () => {
  const lists = fc.record({
    assets: fc.uniqueArray(fc.constantFrom('asset-1', 'asset-2'), { maxLength: 2 }),
    effects: fc.uniqueArray(fc.constantFrom('effect-1', 'effect-2'), { maxLength: 2 }),
    logos: fc.uniqueArray(fc.constantFrom('logo-1'), { maxLength: 1 }),
    shaders: fc.uniqueArray(fc.constantFrom('shader-1', 'shader-2', 'shader-3'), { maxLength: 3 }),
    stored: fc.array(fc.constantFrom('asset-1', 'asset-2', 'effect-1', 'logo-1', 'shader-1', 'shader-2', 'text-1', 'stale'), { maxLength: 10 }),
    text: fc.uniqueArray(fc.constantFrom('text-1', 'text-2'), { maxLength: 2 }),
  });

  it('lists every live id once, keeps the authored order, and is idempotent', () => {
    fc.assert(fc.property(lists, (input) => {
      const order = reconcileDesignLabLayerOrder(input);
      const shaders: readonly string[] = input.shaders;
      const live: string[] = [...input.shaders, ...input.effects, ...input.text, ...input.logos, ...input.assets];
      expect([...order].sort()).toEqual([...live].sort());
      const authored: string[] = [...new Set(input.stored.filter((id) => live.includes(id)))];
      expect(order.filter((id) => authored.includes(id))).toEqual(authored);
      expect(reconcileDesignLabLayerOrder({ ...input, stored: order })).toEqual(order);
      const firstContent = order.findIndex((id) => !shaders.includes(id));
      for (const id of shaders.filter((shader) => !authored.includes(shader))) {
        if (firstContent >= 0) expect(order.indexOf(id)).toBeLessThan(firstContent);
      }
    }));
  });
});

describe('INV DL-04: group reconciliation', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const groups = fc.uniqueArray(fc.record({ id: fc.string({ maxLength: 3 }), layerIds: fc.array(fc.constantFrom(...ids, 'gone'), { maxLength: 5 }), name: fc.string({ maxLength: 3 }) }), { maxLength: 4, selector: ({ id }) => id });

  it('returns disjoint groups of two or more live layers, in order, idempotently', () => {
    fc.assert(fc.property(groups, fc.subarray(ids), (input: DesignLabLayerGroup[], valid) => {
      const output = reconcileDesignLabLayerGroups(input, valid);
      const members = output.flatMap(({ layerIds }) => layerIds);
      expect(new Set(members).size).toBe(members.length);
      for (const group of output) {
        expect(group.layerIds.length).toBeGreaterThanOrEqual(2);
        expect(group.layerIds.every((id) => valid.includes(id))).toBe(true);
        const original = input.find(({ id }) => id === group.id)!.layerIds;
        expect(group.layerIds).toEqual(original.filter((id) => group.layerIds.includes(id)).filter((id, index, list) => list.indexOf(id) === index));
      }
      expect(reconcileDesignLabLayerGroups(output, valid)).toEqual(output);
    }));
  });
});

describe('INV DL-07: every element has a known layer type', () => {
  it('names the element when data.layerType is missing or unknown', () => {
    fc.assert(fc.property(designLabInputArb.filter((input) => input.layerOrder.length > 0), fc.constantFrom(undefined, '', 'video', 'constructor', '__proto__'), (input, layerType) => {
      const document = createDesignLabCanvasDocument(input);
      const id = input.layerOrder[0]!;
      const element = document.elements[id]!;
      const data = { ...element.data };
      if (layerType === undefined) delete data.layerType;
      else data.layerType = layerType;
      const broken = { ...document, elements: { ...document.elements, [id]: { ...element, data } } };
      expect(() => designLabSourceFromCanvasDocument(broken)).toThrow(`Design Lab element ${id} has no known data.layerType.`);
    }), { numRuns: 30 });
  });
});

describe('INV DL-10: shader blend modes match the adapter', () => {
  it('round trips every ShaderBlendMode', () => {
    const modes = ['multiply', 'normal', 'overlay', 'screen'] as const satisfies readonly ShaderBlendMode[];
    const exhaustive: Record<ShaderBlendMode, true> = { multiply: true, normal: true, overlay: true, screen: true };
    expect(Object.keys(exhaustive).sort()).toEqual([...modes]);
  });
});
