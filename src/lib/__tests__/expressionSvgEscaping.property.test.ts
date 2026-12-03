// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';

import { BUILT_IN_BRAND_IDENTITIES } from '../brandIdentity';
import type { CanvasDocument, CanvasElement, CanvasJsonObject } from '../canvasDocument';
import { activeCodeTab, elementComponent, pageElements, patchElement, slotElement } from '../expressionModel';
import { setCodeTab } from '../expressionSource';
import { buildExpressionPageSvg, estimateTextWidth, renderExpressionElement, type ExpressionRenderContext } from '../expressionSvg';
import { createExpressionDocument, expressionColors } from '../expressionTemplates';
import { fc } from './property';

// The editor inserts expression markup with dangerouslySetInnerHTML, so a
// value from a design file or pasted source must never change the markup's
// structure: same elements, no new attributes, no event handlers.

const gt = BUILT_IN_BRAND_IDENTITIES.find(({ id }) => id === 'gt')!;
const BENIGN = '#123456';

/** Strings built from the pieces of markup injection: quotes, brackets, tags and handlers. */
const payloadArb = fc
  .array(fc.constantFrom('"', "'", '<', '>', '/', '&', '=', ' ', '#fff', 'x', 'b', 'image', 'href', 'onerror', 'alert(1)', 'rect', '/>', '"/>'), { maxLength: 12, minLength: 1 })
  .map((pieces) => pieces.join(''))
  .filter((value) => /["<]/.test(value));

function contextFor(document: CanvasDocument): ExpressionRenderContext {
  return {
    assetSource: (id) => (id ? document.assets[id]?.source ?? 'data:image/png;base64,AA==' : null),
    colors: expressionColors(gt),
    fontFamily: (_id, family) => `"${family}", Inter, Arial, sans-serif`,
    greetings: gt.greetings,
    idPrefix: 'p',
    measure: estimateTextWidth,
    pageCount: document.pageIds.length,
    pageIndex: 0,
    products: gt.products,
    proof: gt.proof,
  };
}

type Shape = Array<{ attributes: string[]; tag: string }>;

/** The parsed element structure: each element's tag and attribute names, in document order. */
function shape(markup: string): Shape {
  const host = document.createElement('span');
  host.innerHTML = markup;
  return [...host.querySelectorAll('*')].map((node) => ({
    attributes: [...node.attributes].map(({ name }) => name).sort(),
    tag: node.tagName.toLowerCase(),
  }));
}

function expectSameStructure(injected: string, benign: string) {
  const actual = shape(injected);
  expect(actual.flatMap(({ attributes }) => attributes).filter((name) => name.startsWith('on'))).toEqual([]);
  expect(actual).toEqual(shape(benign));
}

describe('bug 002b761: source values cannot change expression markup', () => {
  it('a page background is escaped', () => {
    const doc = createExpressionDocument('slides', gt);
    const pageId = doc.pageIds[0]!;
    const withBackground = (background: string) => ({ ...doc, pages: { ...doc.pages, [pageId]: { ...doc.pages[pageId]!, background } } });
    fc.assert(fc.property(payloadArb, (payload) => {
      const injected = withBackground(payload);
      const benign = withBackground(BENIGN);
      expectSameStructure(buildExpressionPageSvg(injected, pageId, contextFor(injected)), buildExpressionPageSvg(benign, pageId, contextFor(benign)));
    }));
  });

  it('a text color used as the fill is escaped', () => {
    const doc = createExpressionDocument('blog', gt);
    const headline = slotElement(doc, doc.pageIds[0]!, 'headline')!;
    const render = (color: string) => {
      const patched = patchElement(doc, headline.id, { data: { ...headline.data, fill: '' }, textStyle: { ...headline.textStyle!, color } });
      return renderExpressionElement(patched.elements[headline.id]!, contextFor(patched));
    };
    fc.assert(fc.property(payloadArb, (payload) => expectSameStructure(render(payload), render(BENIGN))));
  });

  it('a code language label is escaped', () => {
    const doc = createExpressionDocument('terminal', gt);
    const code = pageElements(doc, doc.pageIds[0]!).find((element) => elementComponent(element) === 'code')!;
    const render = (language: string) => {
      const patched = setCodeTab(doc, code.id, activeCodeTab(doc.elements[code.id]!)!.id, { language });
      return renderExpressionElement(patched.elements[code.id]!, contextFor(patched));
    };
    // The badge shows the first two characters; a label with a bracket among them is the risky case.
    fc.assert(fc.property(payloadArb.filter((value) => /[<&]/.test(value.slice(0, 2))), (payload) => {
      // 'qq' has no icon, so it renders the same text badge an unknown language gets.
      expectSameStructure(render(payload), render('qq'));
    }));
  });

  it('logo appearance fields of any type cannot inject markup', () => {
    const doc = createExpressionDocument('opengraph', gt);
    const logo = Object.values(doc.elements).find((element) => element.kind === 'logo')!;
    const fieldValue = fc.oneof(payloadArb, fc.integer({ max: 40, min: -40 }), fc.boolean(), fc.constant(null));
    const render = (appearance: CanvasJsonObject) => {
      const element: CanvasElement = { ...logo, data: { ...logo.data, appearance } };
      return renderExpressionElement(element, contextFor(doc));
    };
    const appearanceArb = fc.record({
      borderColor: fieldValue,
      borderWidth: fieldValue,
      shadowBlur: fieldValue,
      shadowColor: fieldValue,
      shadowOffsetX: fieldValue,
      shadowOffsetY: fieldValue,
    }, { requiredKeys: [] });
    // Numbers and booleans may change the filter (a zero border draws none), so the
    // comparison swaps only the strings for a harmless one.
    fc.assert(fc.property(appearanceArb, (fields) => {
      const benignFields = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, typeof value === 'string' ? BENIGN : value]));
      expectSameStructure(
        render({ ...fields, borderEnabled: true, shadowEnabled: true }),
        render({ ...benignFields, borderEnabled: true, shadowEnabled: true }),
      );
    }));
  });
});
