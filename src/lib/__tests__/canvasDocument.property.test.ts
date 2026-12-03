import { describe, expect, it } from 'vitest';

import {
  applyCanvasMutation,
  canvasRevisionFromSignature,
  commitCanvasChange,
  createCanvasDocument,
  createCanvasElement,
  createCanvasHistory,
  createEmbeddedCanvasAsset,
  insertCanvasElement,
  parseCanvasDocument,
  redoCanvasChange,
  registerCanvasAsset,
  serializeCanvasDocument,
  undoCanvasChange,
  type CanvasDocument,
  type CanvasMutation,
} from '../canvasDocument';
import { canvasDocumentArb } from './arbitraries/canvasDocument';
import { finiteCoord } from './arbitraries/geometry';
import { fc } from './property';

// Invariants CD-01 to CD-14 in invariants/INVARIANTS.md. CD-02 (own-record
// references) lives in ownEntry.property.test.ts with the rest of that class.

/** The document as JSON writes it: undefined fields dropped, -0 written as 0. */
function asJson(document: CanvasDocument): unknown {
  return JSON.parse(JSON.stringify(document));
}

function shuffleKeys(value: unknown, flip: boolean): unknown {
  if (Array.isArray(value)) return value.map((item) => shuffleKeys(item, !flip));
  if (!value || typeof value !== 'object') return value;
  const entries = Object.entries(value).map(([key, item]) => [key, shuffleKeys(item, !flip)] as const);
  return Object.fromEntries(flip ? entries.reverse() : entries);
}

describe('INV CD-01 and CD-05: parse after serialize keeps every known field', () => {
  it('returns the document it was given, keyed by id', () => {
    fc.assert(fc.property(canvasDocumentArb, (document) => {
      const parsed = parseCanvasDocument(serializeCanvasDocument(document));
      expect(parsed).toEqual(asJson(document));
      for (const [key, element] of Object.entries(parsed.elements)) expect(element.id).toBe(key);
    }), { numRuns: 60 });
  });
});

describe('INV CD-04: serialization is canonical', () => {
  it('is a fixed point of parse and serialize, whatever the key order', () => {
    fc.assert(fc.property(canvasDocumentArb, fc.boolean(), (document, flip) => {
      const source = serializeCanvasDocument(document);
      expect(serializeCanvasDocument(parseCanvasDocument(source))).toBe(source);
      expect(serializeCanvasDocument(shuffleKeys(document, flip) as CanvasDocument)).toBe(source);
    }), { numRuns: 60 });
  });
});

describe('INV CD-06: non-finite numbers', () => {
  it('refuses to serialize a non-finite typed field', () => {
    fc.assert(fc.property(fc.constantFrom(Number.NaN, Infinity, -Infinity), fc.constantFrom('x', 'y', 'width', 'height', 'rotation'), (value, field) => {
      const document = createCanvasDocument('d', 'b', 't', 100, 100, []);
      const element = createCanvasElement('e', 'E', 'shape', { height: 1, rotation: 0, width: 1, x: 0, y: 0 });
      const broken = insertCanvasElement(document, document.pageIds[0]!, { ...element, bounds: { ...element.bounds, [field]: value } });
      expect(() => serializeCanvasDocument(broken)).toThrow(`elements.e.bounds.${field} must be a finite number.`);
    }));
  });
});

describe('INV CD-07: reading a data URL never throws', () => {
  it('measures any non-base64 payload, stray % included', () => {
    fc.assert(fc.property(fc.string({ maxLength: 40 }), (payload) => {
      const asset = createEmbeddedCanvasAsset({ id: 'a', kind: 'image', name: 'a', source: `data:image/svg+xml,${payload}` });
      expect(asset.byteLength).toBeGreaterThanOrEqual(0);
    }));
    const document = registerCanvasAsset(createCanvasDocument('d', 'b', 't', 10, 10, []), {
      byteLength: 1, id: 'a', kind: 'image', mimeType: 'image/svg+xml', name: 'a', source: 'data:image/svg+xml,<svg width="100%"/>',
    });
    expect(() => serializeCanvasDocument(document)).not.toThrow();
  });
});

describe('INV CD-08: embedded asset sizes', () => {
  it('counts the decoded bytes of a base64 payload', () => {
    fc.assert(fc.property(fc.uint8Array({ maxLength: 200 }), (bytes) => {
      const source = `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`;
      expect(createEmbeddedCanvasAsset({ id: 'a', kind: 'binary', name: 'a', source }).byteLength).toBe(bytes.length);
    }));
  });
});

describe('INV CD-09: revision numbers', () => {
  it('are integers in [1, 2^32 - 1]', () => {
    fc.assert(fc.property(fc.string(), (signature) => {
      const revision = canvasRevisionFromSignature(signature);
      expect(Number.isInteger(revision) && revision >= 1 && revision <= 2 ** 32 - 1).toBe(true);
    }));
  });
});

// The mutation and history helpers have no production caller (CD-10).
function mutationArb(document: CanvasDocument): fc.Arbitrary<CanvasMutation> {
  const ids = Object.keys(document.elements);
  const pageId = document.pageIds[0]!;
  if (!ids.length) return fc.constant({ elementIds: [], type: 'move-elements', deltaX: 1, deltaY: 1 });
  const id = fc.constantFrom(...ids);
  return fc.oneof(
    fc.record({ deltaX: finiteCoord, deltaY: finiteCoord, elementIds: fc.uniqueArray(id, { minLength: 1 }), type: fc.constant('move-elements' as const) }),
    fc.record({ bounds: fc.record({ height: fc.double({ max: 100, min: 1, noNaN: true }) }), elementId: id, type: fc.constant('resize-element' as const) }),
    fc.record({ elementId: id, locked: fc.boolean(), type: fc.constant('set-lock' as const) }),
    fc.record({ elementId: id, index: fc.integer({ max: 8, min: -2 }), pageId: fc.constant(pageId), type: fc.constant('reorder-element' as const) }),
    fc.record({ elementId: id, patch: fc.record({ hidden: fc.boolean(), name: fc.string({ maxLength: 6 }) }), type: fc.constant('update-element' as const) }),
    fc.record({ elementIds: fc.uniqueArray(id, { minLength: 1 }), type: fc.constant('delete-elements' as const) })
  );
}

describe('INV CD-12: history algebra', () => {
  it('undoes a commit, redoes an undo, and keeps one entry per step', () => {
    const scenario = canvasDocumentArb.chain((document) => fc.tuple(fc.constant(document), fc.array(mutationArb(document), { maxLength: 4, minLength: 1 })));
    fc.assert(fc.property(scenario, ([document, mutations]) => {
      let history = createCanvasHistory(document);
      for (const mutation of mutations) {
        const before = history;
        history = commitCanvasChange(history, mutation);
        if (history === before) continue;
        expect(history.future).toEqual([]);
        expect(undoCanvasChange(history).present).toEqual(before.present);
        expect(redoCanvasChange(undoCanvasChange(history)).present).toEqual(history.present);
      }
      const steps = history.past.length;
      const undone = undoCanvasChange(history);
      if (steps > 0) expect(undone.past.length + undone.future.length).toBe(steps);
    }), { numRuns: 40 });
  });
});

describe('INV CD-10 and CD-11 (open): mutations keep a document valid; no-ops change nothing', () => {
  const document = insertCanvasElement(createCanvasDocument('d', 'b', 't', 100, 100, []), 'd-page-1', createCanvasElement('e', 'E', 'shape', { height: 1, rotation: 0, width: 1, x: 0, y: 0 }));

  it.fails('rejects a patch that renames an element', () => {
    expect(() => serializeCanvasDocument(applyCanvasMutation(document, { elementId: 'e', patch: { id: 'f' }, type: 'update-element' }), { portable: false })).not.toThrow();
  });

  it.fails('returns the same document for an empty delete', () => {
    expect(applyCanvasMutation(document, { elementIds: [], type: 'delete-elements' })).toBe(document);
  });
});

describe('INV CD-14 (open): a portable source embeds every referenced asset', () => {
  it.fails('refuses a hidden image whose asset is remote', () => {
    let document = createCanvasDocument('d', 'b', 't', 100, 100, []);
    document = registerCanvasAsset(document, { byteLength: 0, id: 'a', kind: 'image', mimeType: 'image/png', name: 'a', source: 'https://example.com/a.png' });
    document = insertCanvasElement(document, document.pageIds[0]!, { ...createCanvasElement('e', 'E', 'image', { height: 1, rotation: 0, width: 1, x: 0, y: 0 }), assetId: 'a', hidden: true });
    expect(() => serializeCanvasDocument(document)).toThrow('not portable');
  });
});
