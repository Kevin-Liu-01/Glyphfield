import { describe, expect, it, vi } from 'vitest';

import { POST } from '../../app/api/generate/route';
import { planAgentGeneration } from '../agentGeneration';
import {
  createAnimationCanvasDocument,
  parseAnimationCanvasDocument,
  serializeAnimationCanvasDocument,
  type AnimationDocumentInput,
} from '../animationDocument';
import { validateAnimationProjectDocument } from '../animationProjectFile';
import { BUILT_IN_BRAND_IDENTITIES, createBrandIdentity, hydrateBrandIdentities, normalizeBrandIdentity } from '../brandIdentity';
import { addBrandFontFromFile } from '../brandIdentityActions';
import { validateBrandIdentitySource } from '../brandSource';
import {
  canvasRevisionFromSignature,
  canvasSourceContentRevision,
  createCanvasDocument,
  serializeCanvasDocument,
} from '../canvasDocument';
import { encodeCanvasGif, resolveExportDimensions } from '../canvasExport';
import { resolveColorScaleSettings } from '../colorSystem';
import { colorToolSource, colorWorkingState, parseColorToolSource, withColorWorkingState } from '../colorToolSource';
import { normalizeDesignExportSettings } from '../designLabModel';
import { remapDesignLabClipboardSnapshot } from '../designLabClipboard';
import { effectFrameCompositionKey } from '../effectFrameDocument';
import {
  expressionState,
  pageElements,
  readCodeTabs,
  readLockupPartners,
  referencedAssetIds,
  removePage,
  roundBounds,
  slotElement,
} from '../expressionModel';
import { addExpressionLayer, moveExpressionLayers, updateExpressionLayer } from '../expressionOperations';
import { parseExpressionSource, withExpressionMirrors } from '../expressionSource';
import { estimateTextWidth, renderExpressionElement } from '../expressionSvg';
import { applyExpressionLayout, createExpressionDocument, expressionColors, setExpressionFormat } from '../expressionTemplates';
import { setBackgroundImage, setLegacySurface, setMediaSource } from '../expressionToolOperations';
import { readFontAxes } from '../fontAxes';
import { immutableJsonSignature } from '../immutableJsonSignature';
import { moodboardSourceBoards, parseMoodboardOverrides } from '../moodboardBoard';
import { normalizeSourceText } from '../sourceCode';
import { createDefaultFrameSettings, DEFAULT_SETTINGS } from '../studio';

// Each test asserts the correct behavior on the shrunk counterexample from
// invariants/INVARIANTS.md, so it fails today. `it.fails` turns that failure
// into a pass; the day a bug is fixed, its test fails and should become `it`.
// A source that a fix chooses to reject also keeps the invariant, so those
// tests return early when the parse or apply throws.

const gt = BUILT_IN_BRAND_IDENTITIES.find(({ id }) => id === 'gt')!;
const starter = BUILT_IN_BRAND_IDENTITIES.find(({ id }) => id === 'starter')!;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** The editable source an agent reads, as a mutable JSON object. */
function rawSource(document: Parameters<typeof serializeCanvasDocument>[0]) {
  return JSON.parse(serializeCanvasDocument(document, { portable: false }));
}

/** Runs a step that a fix may turn into a rejection; null when it throws. */
function acceptedOrNull<T>(run: () => T): T | null {
  try {
    return run();
  } catch {
    return null;
  }
}

/** Values that occur more than once, in first-seen order. */
function repeated(values: readonly string[]): string[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
}

function animationDocument(settings: object, sources: AnimationDocumentInput['sources'] = []) {
  return createAnimationCanvasDocument({
    brandId: 'b', createdAt: '2026-01-01T00:00:00.000Z', id: 'anim', revision: 1, sources,
    state: {
      backgroundOverrides: {}, frameSettings: {}, includeBrandLogo: false, mode: 'sequence', playbackRate: 1,
      sequenceBackground: createDefaultFrameSettings(DEFAULT_SETTINGS).background,
      sequenceOrder: sources.map(({ id }) => id), settings, textFrames: '',
    },
    title: 'A', updatedAt: '2026-01-01T00:00:00.000Z',
  });
}

/** Total playing time of a GIF in milliseconds, from its Graphic Control Extensions. */
function gifDurationMs(bytes: Uint8Array): number {
  let at = 13;
  const screenFlags = bytes[10]!;
  if (screenFlags & 0x80) at += 3 * (1 << ((screenFlags & 7) + 1));
  const skipSubBlocks = () => {
    while (bytes[at]) at += bytes[at]! + 1;
    at += 1;
  };
  let centiseconds = 0;
  for (;;) {
    const block = bytes[at++];
    if (block === 0x21) {
      if (bytes[at++] === 0xf9) centiseconds += bytes[at + 2]! | (bytes[at + 3]! << 8);
      skipSubBlocks();
    } else if (block === 0x2c) {
      const imageFlags = bytes[at + 8]!;
      at += 9;
      if (imageFlags & 0x80) at += 3 * (1 << ((imageFlags & 7) + 1));
      at += 1;
      skipSubBlocks();
    } else {
      return centiseconds * 10;
    }
  }
}

/** FileReader is browser-only; addBrandFontFromFile reads the font as a data URL. */
class NodeFileReader {
  error: unknown = null;
  result: string | null = null;
  private listeners = new Map<string, Array<() => void>>();
  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((buffer) => {
      this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
      for (const listener of this.listeners.get('load') ?? []) listener();
    });
  }
}

describe('open counterexamples (invariants/INVARIANTS.md)', () => {
  // Expression documents

  // Picking any surface option deletes an uploaded background image and its asset.
  it.fails('EX-02: re-flowing a page keeps layers no layout owns', () => {
    const blank = createExpressionDocument('blog', gt);
    const pageId = blank.pageIds[0]!;
    const document = setBackgroundImage(blank, pageId, { name: 'bg.png', type: 'upload', url: PNG }, gt);
    const background = slotElement(document, pageId, 'background-image')!;
    const next = setLegacySurface(document, pageId, 'white', gt);
    expect(slotElement(next, pageId, 'background-image')?.assetId).toBe(background.assetId);
  });

  // Two uploads that differ only at an unsampled character share an asset id, so the
  // first image layer silently shows the second image.
  it.fails('EX-04: different uploads get different asset ids', () => {
    const payload = (marker: string) => {
      const characters = 'A'.repeat(40_000).split('');
      characters[1001] = marker;
      return `data:image/png;base64,${characters.join('')}`;
    };
    const blank = createExpressionDocument('blog', gt);
    const pageId = blank.pageIds[0]!;
    const first = addExpressionLayer(blank, pageId, { dataUrl: payload('A'), fileName: 'a.png', kind: 'image' }, gt);
    const second = addExpressionLayer(first.document, pageId, { dataUrl: payload('B'), fileName: 'b.png', kind: 'image' }, gt);
    const elements = second.document.elements;
    expect(elements[first.id]!.assetId).not.toBe(elements[second.id]!.assetId);
  });

  // A headline edited in the source panel or through applySource reverts to the old title.
  it.fails('EX-05: applying a source keeps the edited layer content', () => {
    const document = withExpressionMirrors(createExpressionDocument('opengraph', gt));
    const headline = slotElement(document, document.pageIds[0]!, 'headline')!;
    const raw = rawSource(document);
    raw.elements[headline.id].content = 'Edited by agent';
    const parsed = parseExpressionSource(JSON.stringify(raw), 'opengraph', 'opengraph', gt);
    expect(parsed.elements[headline.id]!.content).toBe('Edited by agent');
  });

  // After deleting a slide that shares an element with another, autosave and readSource throw.
  it.fails('EX-07: removing a page leaves no dangling ids', () => {
    const document = withExpressionMirrors(createExpressionDocument('slides', gt));
    const [first, second] = document.pageIds as [string, string];
    const raw = rawSource(document);
    raw.pages[second].elementIds.push(raw.pages[first].elementIds[1]);
    const parsed = acceptedOrNull(() => parseExpressionSource(JSON.stringify(raw), 'slides', 'slides', gt));
    if (!parsed) return;
    const removed = removePage(parsed, first);
    expect(() => serializeCanvasDocument(removed, { portable: false })).not.toThrow();
  });

  // tab.remove throws a TypeError, and removing a partner empties the whole lockup.
  it.fails('EX-08: code tab ids and lockup partner ids are unique', () => {
    const terminal = withExpressionMirrors(createExpressionDocument('terminal', gt));
    const code = pageElements(terminal, terminal.pageIds[0]!).find(({ data }) => data.component === 'code')!;
    const rawTerminal = rawSource(terminal);
    rawTerminal.elements[code.id].data.tabs = [
      { code: 'a', highlight: [], language: 'bash', name: 'a' },
      { code: 'b', highlight: [], id: 'tab-1', language: 'bash', name: 'b' },
    ];
    rawTerminal.elements[code.id].data.activeTab = 'tab-1';
    const parsedTerminal = acceptedOrNull(() => parseExpressionSource(JSON.stringify(rawTerminal), 'terminal', 'terminal', gt));
    if (parsedTerminal) expect(repeated(readCodeTabs(parsedTerminal.elements[code.id]!).map(({ id }) => id))).toEqual([]);

    const partnership = withExpressionMirrors(createExpressionDocument('partnership', gt));
    const lockup = pageElements(partnership, partnership.pageIds[0]!).find(({ data }) => data.component === 'lockup')!;
    const rawPartnership = rawSource(partnership);
    const partners = rawPartnership.elements[lockup.id].data.partners;
    rawPartnership.elements[lockup.id].data.partners = [{ ...partners[0], id: 'x' }, { ...partners[1], id: 'x' }];
    const parsedPartnership = acceptedOrNull(() => parseExpressionSource(JSON.stringify(rawPartnership), 'partnership', 'partnership', gt));
    if (parsedPartnership) expect(repeated(readLockupPartners(parsedPartnership.elements[lockup.id]!).map(({ id }) => id))).toEqual([]);
  });

  // A source with page width 0 is accepted; the next format change moves a layer to
  // x: Infinity and serialization throws.
  it.fails('EX-09: page sizes are positive, so a format change keeps layers finite', () => {
    const blank = createExpressionDocument('opengraph', gt);
    const pageId = blank.pageIds[0]!;
    const added = addExpressionLayer(blank, pageId, { kind: 'shape' }, gt);
    const raw = rawSource(withExpressionMirrors(added.document));
    raw.pages[pageId].width = 0;
    const parsed = acceptedOrNull(() => parseExpressionSource(JSON.stringify(raw), 'opengraph', 'opengraph', gt));
    if (!parsed) return;
    const next = setExpressionFormat(parsed, 'wide', gt);
    expect(() => serializeCanvasDocument(next, { portable: false })).not.toThrow();
  });

  // Switching OpenGraph split -> statement -> split replaces the uploaded photo with the
  // brand device and prunes the upload.
  it.fails('EX-10: switching layout A -> B -> A keeps uploaded media', () => {
    const blank = createExpressionDocument('opengraph', gt, { layout: 'split' });
    const pageId = blank.pageIds[0]!;
    const document = setMediaSource(blank, pageId, { name: 'photo.png', type: 'upload', url: PNG }, gt);
    const upload = slotElement(document, pageId, 'media')!.assetId;
    const back = applyExpressionLayout(applyExpressionLayout(document, pageId, 'statement', gt), pageId, 'split', gt);
    expect(slotElement(back, pageId, 'media')?.assetId).toBe(upload);
  });

  // Each no-op adds an undo step and an autosave write that change nothing.
  it.fails('EX-12: no-op operations return the same document', () => {
    const document = createExpressionDocument('terminal', gt);
    const pageId = document.pageIds[0]!;
    const title = slotElement(document, pageId, 'title')!;
    const state = expressionState(document);
    const results = {
      'layout (same)': applyExpressionLayout(document, pageId, state.pages[pageId]!.layout, gt),
      'format (same)': setExpressionFormat(document, state.format, gt),
      'move 0,0': moveExpressionLayers(document, [title.id], 0, 0),
      'update {}': updateExpressionLayer(document, title.id, {}, gt),
    };
    const changed = Object.entries(results)
      .filter(([, next]) => next !== document)
      .map(([name, next]) => `${name}: revision ${document.revision} -> ${next.revision}`);
    expect(changed).toEqual([]);
  });

  // Every load of a saved source bumps the revision and updatedAt: one extra autosave write.
  it.fails('EX-13: parsing a source keeps its revision', () => {
    const document = withExpressionMirrors(createExpressionDocument('opengraph', gt));
    const parsed = parseExpressionSource(serializeCanvasDocument(document, { portable: false }), 'opengraph', 'opengraph', gt);
    expect(parsed.revision).toBe(document.revision);
  });

  // A layer at 179.996 degrees flips between 180 and -180 on successive edits.
  it.fails('EX-14: roundBounds is idempotent', () => {
    const once = roundBounds({ height: 10, rotation: 179.996, width: 10, x: 0, y: 0 });
    expect(roundBounds(once)).toEqual(once);
  });

  // A code layer without textStyle is accepted from source and renders nothing.
  it.fails('EX-15: a code layer accepted from source renders', () => {
    const document = withExpressionMirrors(createExpressionDocument('terminal', gt));
    const code = pageElements(document, document.pageIds[0]!).find(({ data }) => data.component === 'code')!;
    const raw = rawSource(document);
    delete raw.elements[code.id].textStyle;
    const parsed = acceptedOrNull(() => parseExpressionSource(JSON.stringify(raw), 'terminal', 'terminal', gt));
    if (!parsed) return;
    const markup = renderExpressionElement(parsed.elements[code.id]!, {
      assetSource: () => null, colors: expressionColors(gt), fontFamily: (_id, family) => family, greetings: [],
      idPrefix: 't', measure: estimateTextWidth, pageCount: 1, pageIndex: 0, products: [], proof: [],
    });
    expect(markup).not.toBe('');
  });

  // layer.update with data.slot 'headline' creates a second headline; the next re-flow
  // keeps it and deletes the template headline.
  it.fails('EX-16: a slot names at most one layer per page', () => {
    const blank = createExpressionDocument('opengraph', gt);
    const pageId = blank.pageIds[0]!;
    const added = addExpressionLayer(blank, pageId, { content: 'Agent text', kind: 'text' }, gt);
    const document = acceptedOrNull(() => updateExpressionLayer(added.document, added.id, { data: { slot: 'headline' } }, gt));
    if (!document) return;
    expect(pageElements(document, pageId).filter(({ data }) => data.slot === 'headline').map(({ id }) => id)).toHaveLength(1);
  });

  // Migrated version-1 documents carry a Display font asset nothing uses (size only).
  it.fails('EX-17: a migrated document keeps only referenced assets', () => {
    const migrated = withExpressionMirrors(parseExpressionSource('{}', 'opengraph', 'opengraph', starter));
    const referenced = referencedAssetIds(migrated);
    expect(Object.keys(migrated.assets).filter((id) => !referenced.has(id))).toEqual([]);
  });

  // Export pipeline

  // GIFs play 10 to 20% fast or slow, and differ in length from the MP4 of the same design.
  it.fails('XP-03: a GIF lasts as long as its settings say', async () => {
    let frameIndex = 0;
    const context = {
      getImageData: (_x: number, _y: number, width: number, height: number) => {
        const data = new Uint8ClampedArray(width * height * 4);
        for (let index = 0; index < data.length; index += 4) {
          data[index] = (frameIndex * 37) % 256;
          data[index + 1] = (index / 4) % 256;
          data[index + 2] = 80;
          data[index + 3] = 255;
        }
        return { data };
      },
    };
    const canvas = { getContext: () => context, height: 6, width: 8 } as unknown as HTMLCanvasElement;
    const blob = await encodeCanvasGif({ canvas, durationMs: 1600, fps: 30, renderFrame: (frame) => { frameIndex = frame.index; } });
    expect(gifDurationMs(new Uint8Array(await blob.arrayBuffer()))).toBe(1600);
  });

  // An HTTP design-sequence at 2000 ms opens in Studio as 1600 ms.
  it.fails('XP-04: Studio keeps every export setting HTTP generation accepts', () => {
    const plan = acceptedOrNull(() => planAgentGeneration({ export: { durationMs: 2000, width: 1001 }, kind: 'design-sequence' }));
    if (!plan) return;
    if (plan.kind !== 'design-sequence') throw new Error(`Expected a design-sequence plan, got ${plan.kind}.`);
    expect(normalizeDesignExportSettings(plan.exportSettings).durationMs).toBe(plan.exportSettings.durationMs);
  });

  // A 3491x120 artboard at width 320 exports 320x10 where 11.0 is true: a 9.1% squash.
  // The 1% bound is a chosen tolerance; INVARIANTS.md names no single right fix.
  it.fails('XP-07: even rounding keeps the export aspect within 1%', () => {
    const exported = resolveExportDimensions({ aspectHeight: 120, aspectWidth: 3491, width: 320 });
    expect(Math.abs(exported.height / exported.width / (120 / 3491) - 1)).toBeLessThan(0.01);
  });

  // An Animation project source with fps 0 is accepted; MP4 export then throws (and 120
  // encodes as 120 while GIF clamps to 60). Only the project validator is pure.
  it.fails('XP-09: an Animation source with fps outside 1-60 is rejected', () => {
    expect(() => validateAnimationProjectDocument(animationDocument({ ...DEFAULT_SETTINGS, fps: 0 }))).toThrow();
  });

  // Undo, redo, autosave and revisions (HI-01 to HI-04 are in the hook tests)

  // Version controls show "Saved" for a design that differs from the checkpoint.
  it.fails('HI-05: two different canvas sources get different content revisions', () => {
    const base = createCanvasDocument('doc', 'brand', 'title', 100, 100, []);
    const first = serializeCanvasDocument({ ...base, title: 'Poster toqqquxg' });
    const second = serializeCanvasDocument({ ...base, title: 'Poster sazwujlp' });
    expect(canvasSourceContentRevision(second)).not.toBe(canvasSourceContentRevision(first));
  });

  // A typography change that collides adds no history entry and leaves the old fonts in
  // source, autosave and export. ShaderLabStudio computes this revision inline, so the
  // test checks the same helper composition it uses.
  it.fails('HI-06: two different project typographies get different revisions', () => {
    const typography = (label: string) => ({
      fonts: [{ family: 'Glyphfield Project 62:: Sans', fileName: 'a.woff2', format: 'woff2', id: 'f', label, path: 'data:font/woff2;base64,AAAA', style: 'normal', weight: 400 }],
      id: 'brand',
      name: 'Brand',
      typography: [{ family: 'Glyphfield Project 62:: Sans', fontId: 'f', role: 'Display', usage: 'Headlines' }],
    });
    const first = canvasRevisionFromSignature(immutableJsonSignature(typography('Sans 9563')));
    const second = canvasRevisionFromSignature(immutableJsonSignature(typography('Sans 37558')));
    expect(second).not.toBe(first);
  });

  // Serializers and validators

  // A Color tokens edit the brand validator rejects is stored; every later identity.apply,
  // even { tagline }, then fails and names a field the caller never sent.
  it.fails('SZ-03: the color tokens source accepts only identities the brand validator accepts', () => {
    const identity = createBrandIdentity('Acme', 'acme');
    const state = colorWorkingState(identity);
    const source = colorToolSource(state) as { colors: Record<string, unknown>[] };
    const edited = { ...source, colors: source.colors.map((color, index) => (index === 0 ? { ...color, name: '' } : color)) };
    const next = acceptedOrNull(() => parseColorToolSource(state, edited));
    if (!next) return;
    const applied = JSON.parse(JSON.stringify(withColorWorkingState(identity, next)));
    const errors = validateBrandIdentitySource(applied).issues.filter(({ severity }) => severity === 'error');
    expect(errors.map(({ message }) => message)).toEqual([]);
  });

  // identity.font.add stores weight 400 with range 500-900; every later identity.apply fails.
  it.fails('SZ-04: identity.font.add keeps the default weight inside its range', async () => {
    vi.stubGlobal('FileReader', NodeFileReader);
    try {
      const bytes = new Uint8Array(64);
      bytes.set([0, 1, 0, 0]);
      const file = new File([bytes], 'Acme[wght].ttf', { type: 'font/ttf' });
      const identity = normalizeBrandIdentity(createBrandIdentity('Acme', 'acme'));
      let added: Awaited<ReturnType<typeof addBrandFontFromFile>>;
      try {
        added = await addBrandFontFromFile(identity, { file, weightMin: 500 });
      } catch {
        return;
      }
      expect(added.font.weight).toBeGreaterThanOrEqual(added.font.weightMin ?? 1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // Board edits fail, and saved board overrides are dropped on every render, for an
  // identity whose 700-character challenge the brand validator allows.
  it.fails('SZ-05: a board source accepts its own default copy', () => {
    const identity = createBrandIdentity('Acme', 'acme');
    const long = { ...identity, strategy: { ...identity.strategy, challenge: 'c'.repeat(700) } };
    expect(() => parseMoodboardOverrides(long, moodboardSourceBoards(long, {}), {})).not.toThrow();
  });

  // A design opened in an Estonian browser shows its converter as "unavailable":
  // localeCompare sorts rotationZ before rotationX there.
  it.fails('SZ-07: the effect frame key is the same in every locale', () => {
    const snapshot = () => ({
      assets: [], backgroundColor: '#000000', dimensions: { height: 100, width: 100 },
      effectLayers: [{ id: 'effect-1', kind: 'bayer' }], layerOrder: ['shader-1', 'effect-1'], layerShaders: {}, logos: [],
      shaderLayers: [{ id: 'shader-1', materialId: 'paper-warp', settings: { rotationX: 1, rotationY: 2, rotationZ: 3 } }],
      textLayers: [],
    });
    // A fresh snapshot per locale: keys are cached by snapshot identity.
    const keyIn = (locale: string) => {
      const collator = new Intl.Collator(locale);
      const spy = vi.spyOn(String.prototype, 'localeCompare').mockImplementation(function (this: string, that: string) {
        return collator.compare(String(this), that);
      });
      try {
        return effectFrameCompositionKey(snapshot(), 'effect-1');
      } finally {
        spy.mockRestore();
      }
    };
    expect(keyIn('et-EE')).toBe(keyIn('en-US'));
  });

  // /api/generate returns 200 for a full identity whose logo is a remote URL and embeds
  // that URL in the SVG.
  it.fails('SZ-08: HTTP generation rejects remote asset URLs in a full identity', async () => {
    const identity = JSON.parse(JSON.stringify(hydrateBrandIdentities(null).find(({ id }) => id === 'gt')!));
    identity.id = 'remote-test';
    identity.assets = identity.assets.map((asset: Record<string, unknown>) => (
      asset.type === 'logo' ? { ...asset, path: 'https://remote.invalid/logo.svg' } : asset
    ));
    const response = await POST(new Request('http://localhost/api/generate', {
      body: JSON.stringify({ identity, kind: 'template', output: 'raw', template: 'opengraph' }),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    }));
    expect(response.status).toBe(400);
  });

  // scales: [null] fails with a raw "reading 'id'" instead of naming the field.
  it.fails('SZ-12: the color source rejects a non-object scale and names it', () => {
    const state = colorWorkingState(createBrandIdentity('Acme', 'acme'));
    const source = colorToolSource(state);
    expect(() => parseColorToolSource(state, { ...source, colorSystem: { scales: [null] } })).toThrow(/colorSystem\.scales\[0\]/);
  });

  // darkest 0.5 with lightest 0.5 passes both validators and silently renders with 0.4.
  it.fails('SZ-13: a scale both validators accept renders with the values given', () => {
    const scale = { darkest: 0.5, id: 'ink', lightest: 0.5 };
    const identity = createBrandIdentity('Acme', 'acme');
    const state = colorWorkingState(identity);
    const toolAccepts = acceptedOrNull(() => parseColorToolSource(state, { ...colorToolSource(state), colorSystem: { scales: [scale] } })) !== null;
    const brandAccepts = validateBrandIdentitySource(JSON.parse(JSON.stringify({ ...identity, colorSystem: { scales: [scale] } }))).ok;
    if (!toolAccepts && !brandAccepts) return;
    expect(resolveColorScaleSettings(scale)).toMatchObject({ darkest: 0.5, lightest: 0.5 });
  });

  // Two sources with one id become two pages with one id; the second overwrites the first.
  it.fails('SZ-14: Animation source ids are unique', () => {
    const parsed = acceptedOrNull(() => parseAnimationCanvasDocument(serializeAnimationCanvasDocument(animationDocument(
      { height: 300, width: 1000 },
      [{ fontSize: 48, id: 'same', kind: 'text', text: 'A' }, { fontSize: 48, id: 'same', kind: 'text', text: 'B' }],
    ))));
    if (!parsed) return;
    expect(repeated(parsed.document.pageIds)).toEqual([]);
  });

  // Crafted clipboard text with one id in two layer collections drops a layer from
  // layerOrder on paste.
  it.fails('SZ-17: pasting keeps every clipboard layer in the layer order', () => {
    let count = 0;
    const result = acceptedOrNull(() => remapDesignLabClipboardSnapshot({
      assets: [{ id: 'a' }], backgroundColor: '#000', effectLayers: [], groups: [], layerOrder: ['a'], layerShaders: {}, logos: [],
      ratio: 'wide', shaderLayers: [], shaderSequence: { targetLayerId: null }, textLayers: [{ id: 'a' }],
    }, { createId: (kind) => `${kind}-${++count}` }));
    if (!result) return;
    const { assets, layerOrder, textLayers } = result.snapshot;
    expect([...assets, ...textLayers].map(({ id }) => id).filter((id) => !layerOrder.includes(id))).toEqual([]);
  });

  // The comment on normalizeSourceText promises the same line layout so diagnostics point
  // at the pasted position; a pasted U+2028 becomes a newline and shifts later lines.
  it.fails('SZ-23: normalizing pasted source keeps its line count', () => {
    const pasted = '{ "a": 1}';
    expect(normalizeSourceText(pasted).split('\n').length).toBe(pasted.split('\n').length);
  });

  // An fvar table with axisSize 0 repeats its first axis, and min > max is kept.
  it.fails('SZ-24: font axes are distinct and ordered min <= max', async () => {
    const fvar = new DataView(new ArrayBuffer(16 + 20));
    fvar.setUint16(4, 16);
    fvar.setUint16(8, 2);
    fvar.setUint16(10, 0);
    fvar.setUint32(16, 0x77676874);
    fvar.setInt32(20, 900 * 65536);
    fvar.setInt32(24, 400 * 65536);
    fvar.setInt32(28, 100 * 65536);
    const font = new DataView(new ArrayBuffer(12 + 16 + fvar.byteLength));
    font.setUint32(0, 0x00010000);
    font.setUint16(4, 1);
    font.setUint32(12, 0x66766172);
    font.setUint32(20, 28);
    font.setUint32(24, fvar.byteLength);
    new Uint8Array(font.buffer).set(new Uint8Array(fvar.buffer), 28);
    const axes = (await readFontAxes(font.buffer)) ?? [];
    const problems = axes.flatMap((axis, index) => [
      ...(axis.min > axis.max ? [`${axis.tag}: min ${axis.min} > max ${axis.max}`] : []),
      ...(axes.findIndex(({ tag }) => tag === axis.tag) !== index ? [`${axis.tag} repeated`] : []),
    ]);
    expect(problems).toEqual([]);
  });
});

// Not here: XP-01 (ShaderLabStudio only) and XP-05 (renderElementPng needs a DOM raster).
// HI-01 to HI-04 render React hooks: src/hooks/__tests__/invariantCounterexamples.test.tsx.
