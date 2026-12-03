import { describe, expect, it } from 'vitest';

import { resolveDesignLabFontSize } from '../designLabTypography';
import {
  DESIGN_CANVAS_ID,
  designLayerWorldBounds,
  designSurfaceSize,
  packDesignWorkspace,
  packDesignWorkspaceJson,
  reparentDesignLayer,
  unpackDesignWorkspace,
  unpackDesignWorkspaceJson,
} from '../designWorkspace';
import { finiteCoord, layerTransformArb, near, surfaceArb } from './arbitraries/geometry';
import { fc } from './property';

// Invariants WS-01 to WS-03 in invariants/INVARIANTS.md.

const layerArb = fc.record({
  fontSize: fc.option(fc.double({ max: 400, min: 1, noNaN: true }), { nil: undefined }),
  id: fc.constantFrom('shader-1', 'text-1', 'logo-1', 'asset-1'),
  runs: fc.option(fc.array(fc.record({ end: fc.constant(1), start: fc.constant(0), style: fc.record({ fontSize: fc.double({ max: 200, min: 1, noNaN: true }) }) }), { maxLength: 2 }), { nil: undefined }),
  transform: layerTransformArb,
});
const offsetArb = fc.record({ x: finiteCoord, y: finiteCoord });

function displayScale(surface: { displayScale?: number; snapshot: { dimensions: { height: number; width: number } } }) {
  return designSurfaceSize(surface.snapshot.dimensions, surface.displayScale).width / surface.snapshot.dimensions.width;
}

describe('INV WS-01: reparenting keeps the world-space box', () => {
  it('maps the layer to the same world box, shifted by the offset', () => {
    fc.assert(fc.property(layerArb, surfaceArb, surfaceArb, offsetArb, (layer, from, to, offset) => {
      const before = designLayerWorldBounds(from, layer);
      const after = designLayerWorldBounds(to, reparentDesignLayer(layer, from, to, offset));
      const reach = 1e5;
      expect(near(after.x, before.x + offset.x, reach, 1e-9)).toBe(true);
      expect(near(after.y, before.y + offset.y, reach, 1e-9)).toBe(true);
      expect(near(after.width, before.width, reach, 1e-9)).toBe(true);
      expect(near(after.height, before.height, reach, 1e-9)).toBe(true);
    }));
  });
});

describe('INV WS-02: reparenting keeps world-space type size', () => {
  it('scales the resolved font size and every run by the display-scale ratio', () => {
    fc.assert(fc.property(layerArb.map((layer) => ({ ...layer, id: 'text-1' })), surfaceArb, surfaceArb, (layer, from, to) => {
      const moved = reparentDesignLayer(layer, from, to);
      const worldBefore = resolveDesignLabFontSize(layer, from.snapshot.dimensions.height) * displayScale(from);
      const worldAfter = resolveDesignLabFontSize(moved, to.snapshot.dimensions.height) * displayScale(to);
      expect(near(worldAfter, worldBefore, 1, 1e-9)).toBe(true);
      layer.runs?.forEach((run, index) => {
        expect(near(moved.runs![index]!.style.fontSize! * displayScale(to), run.style.fontSize * displayScale(from), 1, 1e-9)).toBe(true);
      });
    }));
  });
});

describe('INV WS-03: workspace packing round trips', () => {
  const artboardsArb = fc
    .uniqueArray(fc.constantFrom('artboard-a', 'artboard-b', 'artboard-c', DESIGN_CANVAS_ID), { maxLength: 4, minLength: 1 })
    .map((ids) => ids.map((id) => ({ id, name: id.toUpperCase() })));

  it('unpacks what it packs, with the canvas listed last', () => {
    fc.assert(fc.property(artboardsArb.chain((artboards) => fc.tuple(fc.constant(artboards), fc.constantFrom(...artboards.map(({ id }) => id)))), ([artboards, activeId]) => {
      const unpacked = unpackDesignWorkspace(packDesignWorkspace(artboards, activeId));
      const canvas = artboards.filter(({ id }) => id === DESIGN_CANVAS_ID);
      expect(unpacked.artboards).toEqual([...artboards.filter(({ id }) => id !== DESIGN_CANVAS_ID), ...canvas]);
      expect(unpacked.activeArtboardId).toBe(activeId);
    }));
  });

  it('round trips saved JSON through unpack and pack', () => {
    fc.assert(fc.property(artboardsArb.chain((artboards) => fc.tuple(fc.constant(artboards), fc.constantFrom(...artboards.map(({ id }) => id)))), ([artboards, activeId]) => {
      const saved = JSON.parse(JSON.stringify(packDesignWorkspace(artboards, activeId)));
      expect(packDesignWorkspaceJson(unpackDesignWorkspaceJson(saved))).toEqual(saved);
    }));
  });
});
