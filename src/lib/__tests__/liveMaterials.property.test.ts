import { describe, expect, it } from 'vitest';

import {
  DEFAULT_LIVE_MATERIAL_ID,
  LIVE_MATERIAL_OPTIONS,
  liveMaterialMotionRate,
  normalizeLiveMaterialId,
} from '../liveMaterials';
import {
  isShaderLibraryMaterial,
  SHADER_LAB_CATEGORIES,
  SHADER_LAB_FEATURED_IDS,
  SHADER_LAB_FEATURED_MATERIALS,
  SHADER_LAB_KINDS,
  SHADER_LAB_LOADABLE_MATERIAL_IDS,
  SHADER_LAB_SOURCES,
  SHADER_LIBRARY_DEFAULT_IDS,
  SHADER_LIBRARY_SCENES,
  shaderLabCategory,
  shaderLabCategoryCount,
  shaderLabKind,
  shaderLabMaterials,
} from '../shaderLab';
import loadableAtLaneD from './fixtures/loadableMaterialIds.json';
import { fc } from './property';

// Invariants SL-01 to SL-07 in invariants/INVARIANTS.md. Each catalog check is
// exhaustive over the finite catalog, so a pass is a proof for today's ids.

const KNOWN = new Set(LIVE_MATERIAL_OPTIONS.map(({ id }) => id));

describe('INV SL-01: saved material ids stay loadable', () => {
  it('still loads every id that was loadable on 2026-12-03', () => {
    // Retired ids are hidden from the libraries, never deleted (AGENTS.md).
    // If this fails, add the missing id back to the catalog and to RETIRED_MATERIAL_IDS.
    const missing = loadableAtLaneD.filter((id) => !SHADER_LAB_LOADABLE_MATERIAL_IDS.has(id));
    expect(missing).toEqual([]);
  });

  it('never lists a material the libraries leave out', () => {
    for (const material of shaderLabMaterials('', 'all')) expect(isShaderLibraryMaterial(material), material.id).toBe(true);
  });
});

describe('INV SL-02: material ids are unique', () => {
  it('has no two materials with one id', () => {
    expect(KNOWN.size).toBe(LIVE_MATERIAL_OPTIONS.length);
  });
});

describe('INV SL-03: material id normalization', () => {
  it('is the identity on every known id', () => {
    for (const id of KNOWN) expect(normalizeLiveMaterialId(id)).toBe(id);
  });

  it('maps an unknown id to a known one, and a one-word id to the default', () => {
    fc.assert(fc.property(fc.string({ maxLength: 24 }).filter((value) => !KNOWN.has(value as never)), (value) => {
      const id = normalizeLiveMaterialId(value);
      expect(KNOWN.has(id)).toBe(true);
      if (!value.split('-').slice(1).join('-')) expect(id).toBe(DEFAULT_LIVE_MATERIAL_ID);
    }));
  });
});

describe('INV SL-04: featured, default and scene ids are library materials', () => {
  it('resolves every one', () => {
    expect(SHADER_LAB_FEATURED_MATERIALS.map(({ id }) => id)).toEqual(SHADER_LAB_FEATURED_IDS);
    const ids = [...SHADER_LAB_FEATURED_IDS, ...Object.values(SHADER_LIBRARY_DEFAULT_IDS), ...Object.values(SHADER_LIBRARY_SCENES).map(({ materialId }) => materialId)];
    for (const id of ids) {
      expect(SHADER_LAB_LOADABLE_MATERIAL_IDS.has(id), id).toBe(true);
      expect(isShaderLibraryMaterial({ id }), id).toBe(true);
    }
  });
});

describe('INV SL-05: every listing is a permutation of its filter', () => {
  it('lists each matching library material once, for every category, source and kind', () => {
    for (const { id: category } of SHADER_LAB_CATEGORIES) {
      for (const { id: source } of SHADER_LAB_SOURCES) {
        for (const { id: kind } of SHADER_LAB_KINDS) {
          const listed = shaderLabMaterials('', category, source, kind).map(({ id }) => id);
          const expected = LIVE_MATERIAL_OPTIONS.filter((material) => isShaderLibraryMaterial(material)
            && SHADER_LAB_LOADABLE_MATERIAL_IDS.has(material.id)
            && (source === 'all' || material.engine === source)
            && (category === 'all' || shaderLabCategory(material) === category)
            && (kind === 'all' || shaderLabKind(material) === kind)).map(({ id }) => id);
          const label = `${category}/${source}/${kind}`;
          expect(new Set(listed).size, label).toBe(listed.length);
          expect([...listed].sort(), label).toEqual([...expected].sort());
          expect(shaderLabCategoryCount(category, source, kind), label).toBe(listed.length);
        }
      }
    }
  });
});

describe('INV SL-07: motion rate', () => {
  it('is in [0, 2.572] and never decreases with speed', () => {
    const speed = fc.double({ max: 10, min: -1, noNaN: true });
    fc.assert(fc.property(speed, speed, (a, b) => {
      const [slow, fast] = a <= b ? [a, b] : [b, a];
      expect(liveMaterialMotionRate(slow)).toBeLessThanOrEqual(liveMaterialMotionRate(fast));
      expect(liveMaterialMotionRate(fast)).toBeLessThanOrEqual(Math.sqrt(1.5) * 2.1);
      expect(liveMaterialMotionRate(slow)).toBeGreaterThanOrEqual(0);
    }));
  });
});
