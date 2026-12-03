// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';

import { BUILT_IN_BRAND_IDENTITIES } from '../brandIdentity';
import type { CanvasDocument, CanvasElement } from '../canvasDocument';
import { activeCodeTab, elementComponent, pageElements, patchElement, slotElement } from '../expressionModel';
import { setCodeTab } from '../expressionSource';
import {
  buildExpressionPageSvg,
  estimateTextWidth,
  renderExpressionElement,
  type ExpressionRenderContext,
} from '../expressionSvg';
import { createExpressionDocument, expressionColors } from '../expressionTemplates';

// INV EX-01: every value a source can set is escaped before it reaches markup.
// The editor inserts this markup with dangerouslySetInnerHTML, so each case
// parses it the same way and looks for injected elements and handlers.

const gt = BUILT_IN_BRAND_IDENTITIES.find(({ id }) => id === 'gt')!;
const PAYLOAD = '#fff"/><image href="x" onerror="alert(1)"/><rect fill="#fff';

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

function parsed(markup: string): HTMLElement {
  const host = document.createElement('span');
  host.innerHTML = markup;
  return host;
}

function expectNoInjection(markup: string) {
  const host = parsed(markup);
  expect(host.querySelectorAll('[onerror]'), markup).toHaveLength(0);
  expect(host.querySelectorAll('image[href="x"]'), markup).toHaveLength(0);
}

describe('INV EX-01: expression markup escapes source values', () => {
  it('escapes a page background', () => {
    const doc = createExpressionDocument('slides', gt);
    const pageId = doc.pageIds[0]!;
    const injected = { ...doc, pages: { ...doc.pages, [pageId]: { ...doc.pages[pageId]!, background: PAYLOAD } } };
    const svg = buildExpressionPageSvg(injected, pageId, contextFor(injected));
    expectNoInjection(svg);
    expect(parsed(svg).querySelector('svg > rect')?.getAttribute('fill')).toBe(PAYLOAD);
  });

  it('escapes a text color used as the fill', () => {
    const doc = createExpressionDocument('blog', gt);
    const headline = slotElement(doc, doc.pageIds[0]!, 'headline')!;
    const injected = patchElement(doc, headline.id, {
      data: { ...headline.data, fill: '' },
      textStyle: { ...headline.textStyle!, color: PAYLOAD },
    });
    const svg = renderExpressionElement(injected.elements[headline.id]!, contextFor(injected));
    expectNoInjection(svg);
    expect(parsed(svg).querySelector('text')?.getAttribute('fill')).toBe(PAYLOAD);
  });

  it('reads logo appearance by type, so strings and wrong types fall back', () => {
    const doc = createExpressionDocument('opengraph', gt);
    const logo = Object.values(doc.elements).find((element) => element.kind === 'logo')!;
    expect(logo).toBeDefined();
    const element: CanvasElement = {
      ...logo,
      data: {
        ...logo.data,
        appearance: {
          borderColor: 5,
          borderEnabled: true,
          borderWidth: 2,
          shadowColor: PAYLOAD,
          shadowEnabled: true,
          shadowOffsetX: PAYLOAD,
        },
      },
    };
    let svg = '';
    expect(() => { svg = renderExpressionElement(element, contextFor(doc)); }).not.toThrow();
    expectNoInjection(svg);
    const host = parsed(svg);
    expect(host.querySelector('feOffset')?.getAttribute('dx')).toBe('0');
    expect(host.querySelector('feMorphology')?.getAttribute('radius')).toBe('2');
  });

  it('escapes a code language badge', () => {
    let doc = createExpressionDocument('terminal', gt);
    const code = pageElements(doc, doc.pageIds[0]!).find((element) => elementComponent(element) === 'code')!;
    for (const [language, label] of [['<b>', '<B'], ['&x', '&X']] as const) {
      doc = setCodeTab(doc, code.id, activeCodeTab(doc.elements[code.id]!)!.id, { language });
      const svg = renderExpressionElement(doc.elements[code.id]!, contextFor(doc));
      expect(svg).not.toContain(`>${label}<`);
      expect([...parsed(svg).querySelectorAll('text')].some((node) => node.textContent === label), svg).toBe(true);
    }
  });
});
