import { describe, expect, it } from 'vitest';

import { BUILT_IN_BRAND_IDENTITIES, type BrandIdentity } from '../brandIdentity';
import { serializeCanvasDocument, type CanvasDocument } from '../canvasDocument';
import {
  duplicateElements,
  duplicatePage,
  elementSlot,
  EXPRESSION_COLOR_ROLES,
  EXPRESSION_TOOL_KINDS,
  expressionFormats,
  expressionState,
  movePage,
  pruneAssets,
  removeElements,
  removePage,
  reorderElement,
  type ExpressionToolKind,
} from '../expressionModel';
import { addExpressionLayer, EXPRESSION_ADDABLE_LAYERS, moveExpressionLayers, updateExpressionLayer } from '../expressionOperations';
import { parseExpressionSource, withExpressionMirrors } from '../expressionSource';
import { applyExpressionLayout, createExpressionDocument, expressionLayouts, newSlidePage, setExpressionFormat, setPageSurface } from '../expressionTemplates';
import { setLegacySurface } from '../expressionToolOperations';
import { fc } from './property';

// Invariants EX-18 and EX-19 in invariants/INVARIANTS.md.

function withoutClock(document: CanvasDocument) {
  const { revision: _revision, updatedAt: _updatedAt, ...rest } = JSON.parse(JSON.stringify(document)) as CanvasDocument;
  return rest;
}

function roundTrip(document: CanvasDocument, kind: ExpressionToolKind, identity: BrandIdentity) {
  return parseExpressionSource(serializeCanvasDocument(document, { portable: false }), kind, kind, identity);
}

function pageIssues(document: CanvasDocument, pageId: string, owner: Map<string, string>): string[] {
  const issues: string[] = [];
  const slots = new Set<string>();
  for (const id of document.pages[pageId]!.elementIds) {
    if (owner.has(id)) issues.push(`${id} listed on ${owner.get(id)} and ${pageId}`);
    owner.set(id, pageId);
    if (!Object.hasOwn(document.elements, id)) {
      issues.push(`dangling ${pageId}/${id}`);
      continue;
    }
    const element = document.elements[id]!;
    const slot = elementSlot(element);
    if (slot && slots.has(slot)) issues.push(`slot ${slot} twice on ${pageId}`);
    if (slot) slots.add(slot);
    if (element.bounds.width < 1 || element.bounds.height < 1) issues.push(`bounds under 1 px on ${id}`);
  }
  return issues;
}

/** Every id resolves, sits on one page, holds one slot per page, and is at least 1 px; no asset is unused. */
function structuralIssues(document: CanvasDocument): string[] {
  const owner = new Map<string, string>();
  const issues = document.pageIds.flatMap((pageId) => pageIssues(document, pageId, owner));
  if (Object.keys(document.elements).some((id) => !owner.has(id))) issues.push('orphan elements');
  if (Object.keys(expressionState(document).pages).sort().join() !== [...document.pageIds].sort().join()) issues.push('state.pages differs from pageIds');
  if (pruneAssets(document) !== document) issues.push('unreferenced assets kept');
  return issues;
}

type Operation = (document: CanvasDocument, pick: <T>(values: readonly T[]) => T, identity: BrandIdentity, kind: ExpressionToolKind) => CanvasDocument;

const somePage = (document: CanvasDocument, pick: <T>(values: readonly T[]) => T) => pick(document.pageIds);
const someElement = (document: CanvasDocument, pick: <T>(values: readonly T[]) => T) => {
  const ids = document.pages[somePage(document, pick)]!.elementIds;
  return ids.length ? pick(ids) : null;
};

const OPERATIONS: Operation[] = [
  (d, pick, identity) => addExpressionLayer(d, somePage(d, pick), { kind: pick(EXPRESSION_ADDABLE_LAYERS.filter((kind) => kind !== 'image')) }, identity).document,
  (d, pick, identity) => { const id = someElement(d, pick); return id ? updateExpressionLayer(d, id, { bounds: { x: pick([0, 40, 400]) }, opacity: pick([0.2, 1]) }, identity) : d; },
  (d, pick, identity) => { const id = someElement(d, pick); return id ? updateExpressionLayer(d, id, { fill: pick(EXPRESSION_COLOR_ROLES) }, identity) : d; },
  (d, pick) => { const id = someElement(d, pick); return id ? duplicateElements(d, [id]).document : d; },
  (d, pick) => { const id = someElement(d, pick); return id ? removeElements(d, [id]) : d; },
  (d, pick) => { const id = someElement(d, pick); return id ? reorderElement(d, id, pick(['front', 'back', 'forward', 'backward'] as const)) : d; },
  (d, pick, identity, kind) => applyExpressionLayout(d, somePage(d, pick), pick(expressionLayouts(kind)).id, identity),
  (d, pick, identity, kind) => setExpressionFormat(d, pick(expressionFormats(kind)).id, identity),
  (d, pick, identity) => setPageSurface(d, somePage(d, pick), pick(EXPRESSION_COLOR_ROLES), identity),
  (d, pick, identity) => setLegacySurface(d, somePage(d, pick), pick(['dark', 'grid', 'noise', 'white'] as const), identity),
  (d, pick) => { const id = someElement(d, pick); return id ? moveExpressionLayers(d, [id], 3, -2) : d; },
];

const SLIDE_OPERATIONS: Operation[] = [
  (d, pick, identity) => newSlidePage(d, identity, pick(expressionLayouts('slides')).id, pick([0, 1, 3])).document,
  (d, pick) => duplicatePage(d, somePage(d, pick)).document,
  (d, pick) => (d.pageIds.length > 1 ? removePage(d, somePage(d, pick)) : d),
  (d, pick) => movePage(d, somePage(d, pick), pick([0, 1, 4])),
];

describe('INV EX-18: fresh documents round trip', () => {
  it('parses every built-in identity and kind back to the same document', () => {
    for (const identity of BUILT_IN_BRAND_IDENTITIES) {
      for (const kind of EXPRESSION_TOOL_KINDS) {
        const document = withExpressionMirrors(createExpressionDocument(kind, identity));
        expect(withoutClock(roundTrip(document, kind, identity)), `${identity.id}/${kind}`).toEqual(withoutClock(document));
        expect(structuralIssues(document), `${identity.id}/${kind}`).toEqual([]);
      }
    }
  });
});

describe('INV EX-19: edited documents keep their structure and round trip', () => {
  it('holds after any sequence of editor operations', () => {
    const scenario = fc.record({
      choices: fc.array(fc.nat(), { maxLength: 60, minLength: 1 }),
      identity: fc.constantFrom(...BUILT_IN_BRAND_IDENTITIES),
      kind: fc.constantFrom(...EXPRESSION_TOOL_KINDS),
      steps: fc.integer({ max: 8, min: 1 }),
    });
    fc.assert(fc.property(scenario, ({ choices, identity, kind, steps }) => {
      let cursor = 0;
      const pick = <T,>(values: readonly T[]): T => values[choices[cursor++ % choices.length]! % values.length]!;
      const operations = kind === 'slides' ? [...OPERATIONS, ...SLIDE_OPERATIONS] : OPERATIONS;
      let document = createExpressionDocument(kind, identity);
      for (let step = 0; step < steps; step += 1) {
        document = pick(operations)(document, pick, identity, kind);
        expect(structuralIssues(document)).toEqual([]);
      }
      const mirrored = withExpressionMirrors(document);
      const parsed = roundTrip(mirrored, kind, identity);
      expect(withoutClock(parsed)).toEqual(withoutClock(mirrored));
      expect(withoutClock(roundTrip(parsed, kind, identity))).toEqual(withoutClock(parsed));
    }), { numRuns: 60 });
  }, 60_000);
});
