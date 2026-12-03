import { describe, expect, it } from 'vitest';

import {
  DEFAULT_LIVE_MATERIAL_ID,
  LIVE_MATERIAL_OPTIONS,
  liveMaterialMotionRate,
  liveMaterialMotionTimeMs,
  normalizeLiveMaterialId,
  shaderGradientPathRadius,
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

// Lane C: fixed bugs as properties (bug-properties/RESULTS.md).

/** Every double (NaN, ±∞, ±0 and huge values), weighted toward authoring speeds. */
const anySpeed = fc.oneof(fc.double(), fc.double({ max: 4, min: -2, noNaN: true }));
const finiteSpeed = fc.oneof(
  fc.double({ noDefaultInfinity: true, noNaN: true }),
  fc.double({ max: 4, min: -2, noNaN: true }),
);

describe('bug dbdddf0: the sphere path radius stays within 0.5', () => {
  it('maps every speed into [0, 0.5], and to 0 unless it is a positive finite number', () => {
    fc.assert(fc.property(anySpeed, (speed) => {
      const radius = shaderGradientPathRadius(speed);
      expect(radius).toBeGreaterThanOrEqual(0);
      expect(radius).toBeLessThanOrEqual(0.5);
      if (!(Number.isFinite(speed) && speed > 0)) expect(radius).toBe(0);
    }));
  });

  it('never shrinks the path as a finite speed grows', () => {
    fc.assert(fc.property(finiteSpeed, finiteSpeed, (a, b) => {
      const [low, high] = a <= b ? [a, b] : [b, a];
      expect(shaderGradientPathRadius(low)).toBeLessThanOrEqual(shaderGradientPathRadius(high));
    }));
  });
});

describe('bug ef1e719-e: low speeds move faster than linear, within [0, 3]', () => {
  it('maps every speed into [0, 3], and to 0 exactly when it is not a positive finite number', () => {
    fc.assert(fc.property(anySpeed, (speed) => {
      const rate = liveMaterialMotionRate(speed);
      expect(rate).toBeGreaterThanOrEqual(0);
      expect(rate).toBeLessThanOrEqual(3);
      expect(rate === 0).toBe(!(Number.isFinite(speed) && speed > 0));
    }));
  });

  it('is nondecreasing in a finite speed', () => {
    fc.assert(fc.property(finiteSpeed, finiteSpeed, (a, b) => {
      const [low, high] = a <= b ? [a, b] : [b, a];
      expect(liveMaterialMotionRate(low)).toBeLessThanOrEqual(liveMaterialMotionRate(high));
    }));
  });

  it('moves an authoring speed in (0, 1.5] faster than the speed itself', () => {
    // The bug applied speed linearly, so 0.2 animated at 0.2x and looked frozen.
    fc.assert(fc.property(fc.double({ max: 1.5, min: 0, minExcluded: true, noNaN: true }), (speed) => {
      expect(liveMaterialMotionRate(speed)).toBeGreaterThan(speed);
    }));
  });

  it('scales a positive finite time by the rate, and maps every other time to 0', () => {
    fc.assert(fc.property(fc.oneof(fc.double(), fc.double({ max: 1e7, min: -1e3, noNaN: true })), anySpeed, (timeMs, speed) => {
      const expected = Number.isFinite(timeMs) && timeMs > 0 ? timeMs * liveMaterialMotionRate(speed) : 0;
      expect(liveMaterialMotionTimeMs(timeMs, speed)).toBe(expected);
    }));
  });
});
