import { describe, expect, it } from 'vitest';

import { serializeCanvasDocument } from '@/lib/canvasDocument';
import { parseLottieWorkspaceSource, type LottieCanvasState } from '@/lib/lottieCanvasDocument';
import { DEFAULT_LIVE_MATERIAL_ID, DEFAULT_LIVE_MATERIAL_SETTINGS } from '@/lib/liveMaterials';
import { createStudioCanvasDocument } from '@/lib/studioCanvasDocument';
import { fc } from './property';

const fallback: LottieCanvasState = {
  appearance: {
    accentColor: '#533AFD',
    artColor: '#FFFFFF',
    cornerRadius: 8,
    secondaryColor: '#73BFC4',
    strokeWidth: 2,
  },
  background: {
    color: '#111216',
    materialId: DEFAULT_LIVE_MATERIAL_ID,
    materialSettings: DEFAULT_LIVE_MATERIAL_SETTINGS,
    style: 'solid',
    transparent: false,
  },
  canvasPreset: 'landscape',
  playback: {
    fit: 'contain',
    interpolate: true,
    loop: true,
    mode: 'forward',
    segmentEnd: 239,
    segmentStart: 0,
    speed: 1,
  },
  source: {
    category: 'Product',
    data: { fr: 60, layers: [] },
    description: 'Fallback animation',
    fileName: 'fallback.json',
    format: 'json',
    id: 'fallback',
    name: 'Fallback',
    provenance: 'Glyphfield example',
  },
};

function portableSource(state: LottieCanvasState): string {
  return serializeCanvasDocument(createStudioCanvasDocument({
    background: state.background.color,
    brandId: 'gt',
    createdAt: '2026-09-01T00:00:00.000Z',
    height: 750,
    id: 'gt:lottie:property',
    layers: [{
      bounds: { height: 750, rotation: 0, width: 1200, x: 0, y: 0 },
      id: 'lottie-animation',
      kind: 'component',
      name: 'Animation',
    }],
    revision: 4,
    state,
    title: 'Lottie property',
    toolId: 'lottie',
    updatedAt: '2026-09-01T00:00:00.000Z',
    width: 1200,
  }));
}

type Provenance = LottieCanvasState['source']['provenance'];

const provenanceArb: fc.Arbitrary<Provenance> = fc.oneof(
  fc.constantFrom<Provenance>('Glyphfield example', 'Local import'),
  // Hand-edited or older sources may carry any string; only the exact example label counts.
  fc.constantFrom('glyphfield example', 'Glyphfield example ', 'Pasted JSON', '').map((value) => value as Provenance),
);

const lottieDataArb = fc.record({
  fr: fc.integer({ max: 120, min: 1 }),
  layers: fc.array(fc.record({ ind: fc.nat({ max: 40 }), nm: fc.string({ maxLength: 8 }), ty: fc.constantFrom(0, 1, 2, 3, 4, 5) }), { maxLength: 3 }),
  op: fc.integer({ max: 600, min: 1 }),
});

const fallbackArb: fc.Arbitrary<LottieCanvasState> = fc.record({
  brandLogo: fc.option(fc.boolean(), { nil: undefined }),
  provenance: fc.constantFrom<Provenance>('Glyphfield example', 'Local import'),
}).map(({ brandLogo, provenance }) => ({
  ...fallback,
  appearance: { ...fallback.appearance, ...(brandLogo === undefined ? {} : { brandLogo }) },
  source: { ...fallback.source, provenance },
}));

describe('bug 32d8a1e: only Glyphfield examples default to showing the brand logo', () => {
  it('a saved source without appearance.brandLogo shows the logo exactly when it is a Glyphfield example', () => {
    fc.assert(fc.property(provenanceArb, lottieDataArb, fallbackArb, (provenance, data, restoreFallback) => {
      const saved: LottieCanvasState = { ...fallback, source: { ...fallback.source, data, provenance } };
      const parsed = parseLottieWorkspaceSource(portableSource(saved), restoreFallback);
      expect(parsed.state.appearance.brandLogo).toBe(provenance === 'Glyphfield example');
    }));
  });

  it('an explicit brandLogo round-trips whatever the provenance', () => {
    fc.assert(fc.property(provenanceArb, fc.boolean(), fallbackArb, (provenance, brandLogo, restoreFallback) => {
      const saved: LottieCanvasState = {
        ...fallback,
        appearance: { ...fallback.appearance, brandLogo },
        source: { ...fallback.source, provenance },
      };
      expect(parseLottieWorkspaceSource(portableSource(saved), restoreFallback).state.appearance.brandLogo).toBe(brandLogo);
    }));
  });

  it('raw pasted Lottie JSON never shows the brand logo, whatever the current document had', () => {
    fc.assert(fc.property(lottieDataArb, fallbackArb, (data, restoreFallback) => {
      expect(parseLottieWorkspaceSource(JSON.stringify(data), restoreFallback).state.appearance.brandLogo).toBe(false);
    }));
  });
});
