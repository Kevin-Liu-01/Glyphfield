import { describe, expect, it } from 'vitest';

import { BUILT_IN_BRAND_IDENTITIES } from '../brandIdentity';
import { addExpressionLayer } from '../expressionOperations';
import { createExpressionDocument } from '../expressionTemplates';
import { setLegacySurface } from '../expressionToolOperations';
import { fc } from './property';

// Invariant EX-03 in invariants/INVARIANTS.md.

const gt = BUILT_IN_BRAND_IDENTITIES.find(({ id }) => id === 'gt')!;
const step = fc.oneof(fc.constant({ kind: 'texture' as const }), fc.record({ surface: fc.constantFrom('white' as const, 'dark' as const, 'grid' as const, 'noise' as const) }));

describe('INV EX-03: element ids are unique within a page', () => {
  it('keeps ids unique through any mix of texture layers and surface changes', () => {
    fc.assert(fc.property(fc.constantFrom('blog' as const, 'slides' as const), fc.array(step, { maxLength: 6, minLength: 1 }), (kind, steps) => {
      let document = createExpressionDocument(kind, gt);
      const pageId = document.pageIds[0]!;
      for (const next of steps) {
        document = 'kind' in next
          ? addExpressionLayer(document, pageId, { kind: 'texture' }, gt).document
          : setLegacySurface(document, pageId, next.surface, gt);
        const ids = document.pages[pageId]!.elementIds;
        expect(new Set(ids).size).toBe(ids.length);
      }
    }), { numRuns: 40 });
  });
});
