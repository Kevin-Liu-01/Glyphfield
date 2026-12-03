import { describe, expect, it } from 'vitest';

import { planAgentGeneration } from '../agentGeneration';
import {
  createAnimationCanvasDocument,
  parseAnimationCanvasDocument,
  serializeAnimationCanvasDocument,
  type AnimationDocumentInput,
} from '../animationDocument';
import { createBrandIdentity } from '../brandIdentity';
import { applyBrandIdentitySource, validateBrandIdentitySource } from '../brandSource';
import { createCanvasDocument, createCanvasElement, insertCanvasElement, parseCanvasDocument } from '../canvasDocument';
import { resolveExpressionColor } from '../expressionModel';
import { expressionColors } from '../expressionTemplates';
import { ownEntry } from '../ownEntry';
import { createStudioCanvasDocument } from '../studioCanvasDocument';
import { fc } from './property';

// A bracket lookup on a plain object also finds these, so an id or key equal
// to one of them used to resolve to a function. Each block below is one site
// listed in invariants/INVARIANTS.md.
const PROTOTYPE_NAMES = Object.getOwnPropertyNames(Object.prototype);
const prototypeName = fc.constantFrom(...PROTOTYPE_NAMES);
const keyArb = fc.oneof(prototypeName, fc.string({ maxLength: 8 }));

describe('ownEntry', () => {
  it('finds exactly the own entries of a record', () => {
    fc.assert(fc.property(fc.dictionary(fc.string({ maxLength: 8 }), fc.integer()), keyArb, (record, key) => {
      expect(ownEntry(record, key)).toBe(Object.hasOwn(record, key) ? record[key] : undefined);
    }));
  });
});

describe('INV CD-02: canvas references name own records', () => {
  const base = () => {
    const document = createCanvasDocument('d', 'b', 't', 100, 100, []);
    return insertCanvasElement(document, document.pageIds[0]!, createCanvasElement('e', 'E', 'shape', { height: 1, rotation: 0, width: 1, x: 0, y: 0 }));
  };

  it('rejects a page id that only exists on Object.prototype', () => {
    fc.assert(fc.property(prototypeName, (name) => {
      expect(() => parseCanvasDocument(JSON.stringify({ ...base(), pageIds: [name] }))).toThrow('pageIds references a missing page.');
    }));
  });

  it('rejects an element id that only exists on Object.prototype', () => {
    fc.assert(fc.property(prototypeName, (name) => {
      const document = base();
      const page = document.pages[document.pageIds[0]!]!;
      const source = JSON.stringify({ ...document, pages: { [page.id]: { ...page, elementIds: [name] } } });
      expect(() => parseCanvasDocument(source)).toThrow('references a missing element');
    }));
  });
});

describe('INV SZ-01: unknown brand fields are warnings, whatever their name', () => {
  it('validates a patch with a prototype-named field without throwing', () => {
    fc.assert(fc.property(prototypeName, fc.oneof(fc.constant({ a: 1 }), fc.constant('x')), (name, value) => {
      const result = validateBrandIdentitySource({ [name]: value }, 'patch');
      expect(result.issues).toContainEqual(expect.objectContaining({ code: 'unknown_field', path: name, severity: 'warning' }));
      expect(result.ok).toBe(true);
    }));
  });

  it('merges a patch with a prototype-named field without throwing', () => {
    const identity = createBrandIdentity('Acme', 'acme');
    fc.assert(fc.property(prototypeName, (name) => {
      expect(() => applyBrandIdentitySource(identity, { strategy: { [name]: { a: 1 } } }, { mode: 'merge' })).not.toThrow();
    }));
  });
});

describe('INV SZ-09: shader.settings accepts only shared controls', () => {
  it('rejects a prototype-named setting with a 400 error', () => {
    fc.assert(fc.property(prototypeName, (name) => {
      expect(() => planAgentGeneration({ kind: 'design-sequence', shader: { settings: { [name]: '#112233' } } }))
        .toThrow(`shader.settings.${name} is not a shared material control.`);
    }));
  });
});

describe('INV EX-06: expression lookups find only real entries', () => {
  it('generates every template for a brand named Constructor', () => {
    for (const template of ['opengraph', 'terminal', 'blog', 'slides', 'partnership']) {
      expect(() => planAgentGeneration({ identity: { name: 'Constructor', preset: 'custom' }, kind: 'template', template }), template).not.toThrow();
    }
  });

  it('falls back for a color role named like an Object.prototype property', () => {
    const colors = expressionColors(createBrandIdentity('Acme', 'acme'));
    fc.assert(fc.property(prototypeName, (name) => {
      expect(resolveExpressionColor(name, colors, '#000000')).toBe('#000000');
    }));
  });
});

describe('INV SZ-15 and SZ-16: animation and studio ids', () => {
  it('does not resolve an audio asset id of "constructor" to Object', () => {
    const input: AnimationDocumentInput = {
      brandId: 'b', createdAt: '2026-01-01T00:00:00.000Z', id: 'anim', revision: 1,
      sources: [{ id: 't1', kind: 'text', text: 'Hi' } as never],
      state: {
        backgroundOverrides: {}, frameSettings: {}, includeBrandLogo: false, mode: 'sequence', playbackRate: 1,
        sequenceBackground: {}, sequenceOrder: ['t1'], settings: { height: 300, width: 1000 } as never, textFrames: '',
      } as never,
      title: 'A', updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const document = createAnimationCanvasDocument(input);
    const animation = JSON.parse(JSON.stringify(document.metadata.animation));
    animation.audio = { assets: [{ assetId: 'constructor', durationMs: 1000, id: 'a1', source: 'data:audio/mpeg;base64,AAAA' }], clips: [], muted: false, volume: 1 };
    const parsed = parseAnimationCanvasDocument(serializeAnimationCanvasDocument({ ...document, metadata: { ...document.metadata, animation } } as never));
    expect(parsed.state.audio?.assets[0]?.name).not.toBe('Object');
  });

  it('accepts a studio layer named "constructor"', () => {
    const document = createStudioCanvasDocument({
      background: '#000', brandId: 'b', createdAt: 'x', height: 10, id: 'd',
      layers: [{ bounds: { height: 1, rotation: 0, width: 1, x: 0, y: 0 }, id: 'constructor', kind: 'shape', name: 'L' }],
      revision: 1, state: {}, title: 't', toolId: 'lottie', updatedAt: 'x', width: 10,
    } as never);
    expect(ownEntry(document.elements, 'constructor')?.id).toBe('constructor');
  });
});
