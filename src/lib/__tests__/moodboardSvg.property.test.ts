import { describe, expect, it } from 'vitest';

import { BRAND_SURFACE_TONES } from '../brandOutputKit';
import { MOODBOARD_COMPOSITIONS } from '../moodboard';
import { MOODBOARD_TILE_VARIANTS, type MoodboardTile, type MoodboardTileCopy, type MoodboardTileKind } from '../moodboardBoard';
import { layoutMoodboard, renderMoodboardTile, type MoodboardSvgAssets } from '../moodboardSvg';
import { brandIdentityArb, brandLineArb } from './arbitraries/brandIdentity';
import { fc } from './property';

const ASSETS: MoodboardSvgAssets = {
  markDark: 'data:image/svg+xml;base64,DARK',
  markLight: 'data:image/svg+xml;base64,LIGHT',
};

function tileOf(kind: MoodboardTileKind, variant: string, copy: MoodboardTileCopy, tone: MoodboardTile['tone'] = 'paper'): MoodboardTile {
  return { assetId: '', copy, hidden: false, id: kind, kind, span: 6, tone, variant };
}

function unescapeXml(value: string): string {
  return value.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&');
}

/** Every `<text>` in document order, with its tspans joined by a space and entities decoded. */
function svgTexts(markup: string): Array<{ attrs: string; text: string }> {
  return [...markup.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].map(([, attrs, inner]) => {
    const spans = [...inner!.matchAll(/<tspan\b[^>]*>([\s\S]*?)<\/tspan>/g)].map(([, text]) => text!);
    return { attrs: attrs!, text: unescapeXml(spans.length ? spans.join(' ') : inner!.replace(/<[^>]+>/g, '')) };
  });
}

/** Filled `<rect>`s (frames use fill="none") in document order. */
function filledRects(markup: string): Array<{ h: number; w: number; x: number; y: number }> {
  return [...markup.matchAll(/<rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="([^"]+)"/g)]
    .filter(([, , , , , fill]) => fill !== 'none')
    .map(([, x, y, w, h]) => ({ h: Number(h), w: Number(w), x: Number(x), y: Number(y) }));
}

const normalize = (value: string) => value.trim().split(/\s+/).join(' ');

/** Rendered text equals the copy, or is the copy clipped at a word with an ellipsis. */
function rendersCopy(rendered: string, copy: string): boolean {
  const expected = normalize(copy);
  if (rendered === expected) return true;
  return rendered.endsWith('…') && rendered.length > 1 && expected.startsWith(rendered.slice(0, -1));
}

const toneArb = fc.constantFrom(...BRAND_SURFACE_TONES);

/** The web tile's body slot bottom and its CTA button top. */
function webTileGap(identity: Parameters<typeof renderMoodboardTile>[0]['identity'], variant: string, width: number, height: number, headline: string, body: string, tone: MoodboardTile['tone']) {
  const tile = tileOf('web', variant, { body, caption: 'Docs  Pricing', headline }, tone);
  const render = renderMoodboardTile({ assets: ASSETS, height, identity, scope: 'p', tile, width });
  const bodySlot = render.slots.find((slot) => slot.field === 'body')!;
  // The button is the last rounded rect on the tile.
  const buttons = [...render.markup.matchAll(/<rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="[\d.]+" height="[\d.]+" fill="[^"]+" rx="[^"]+"\/>/g)];
  return { bodyBottom: bodySlot.y + bodySlot.height, buttonTop: Number(buttons.at(-1)![2]) };
}

describe('bug 1694e3e-b: the web tile button never lands on the body copy', () => {
  const webArgs = [brandIdentityArb(), fc.constantFrom(...MOODBOARD_TILE_VARIANTS.web), brandLineArb(12), brandLineArb(40), toneArb] as const;

  it('keeps the body slot above the CTA button at every size a board lays out', () => {
    // Every default board tile is at least 189 px high; below about 0.07 × width + 130 px the
    // minimum type sizes alone outgrow the hero (see the it.fails below).
    const sizeArb = fc.integer({ max: 1520, min: 260 }).chain((width) => fc.tuple(fc.constant(width), fc.integer({ max: 900, min: Math.ceil(width * 0.07 + 130) })));
    fc.assert(
      fc.property(...webArgs, sizeArb, (identity, variant, headline, body, tone, [width, height]) => {
        const { bodyBottom, buttonTop } = webTileGap(identity, variant, width, height, headline, body, tone);
        // Attributes are rounded to 0.1 px.
        expect(bodyBottom).toBeLessThanOrEqual(buttonTop + 0.05);
      }),
    );
  });

  // Bug on main: a 1480 x 200 web tile (hero, headline "build", body "build") draws the button 0.1 px
  // over the body, and shorter wide tiles overlap more. The 10 px headline and 8 px body minimum
  // sizes are set even when the height budget in renderWeb (moodboardSvg.ts:597) is smaller.
  it.fails('keeps the body slot above the CTA button at every tile size', () => {
    fc.assert(
      fc.property(...webArgs, fc.integer({ max: 1520, min: 260 }), fc.integer({ max: 900, min: 120 }), (identity, variant, headline, body, tone, width, height) => {
        const { bodyBottom, buttonTop } = webTileGap(identity, variant, width, height, headline, body, tone);
        expect(bodyBottom).toBeLessThanOrEqual(buttonTop + 0.05);
      }),
    );
  });
});

describe('bug 1694e3e-c: the proportion accent block stops at the signal block', () => {
  it('ends the accent block where the signal block starts', () => {
    fc.assert(
      fc.property(
        brandIdentityArb({ copy: false, samples: false }),
        fc.integer({ max: 1520, min: 200 }),
        fc.integer({ max: 900, min: 160 }),
        toneArb,
        (identity, width, height, tone) => {
          const tile = tileOf('palette', 'proportion', { body: '', caption: 'Proportion · roles', headline: 'Colour' }, tone);
          const rects = filledRects(renderMoodboardTile({ assets: ASSETS, height, identity, scope: 'p', tile, width }).markup);
          // Background, then dominant, support, accent and signal.
          const [, , , accent, signal] = rects;
          expect(accent!.x + accent!.w).toBeLessThanOrEqual(signal!.x + 0.15);
        },
      ),
    );
  });
});

/** Every tile kind and variant. */
const KIND_VARIANTS = (Object.entries(MOODBOARD_TILE_VARIANTS) as Array<[MoodboardTileKind, readonly string[]]>)
  .flatMap(([kind, variants]) => variants.map((variant) => ({ kind, variant })));

describe('bug 0028a44-b: tile captions sit under the headline in the copy\'s own case', () => {
  type TileCase = { caption: string; height: number; identity: Parameters<typeof renderMoodboardTile>[0]['identity']; tile: MoodboardTile; width: number };

  /** A default board tile at its laid-out size, with an edited caption. */
  const boardTileArb: fc.Arbitrary<TileCase> = fc
    .tuple(brandIdentityArb(), fc.constantFrom(...MOODBOARD_COMPOSITIONS), fc.nat(), brandLineArb(3))
    .map(([identity, composition, index, caption]) => {
      const tiles = layoutMoodboard(identity, composition).tiles;
      const { rect, tile } = tiles[index % tiles.length]!;
      return { caption, height: rect.height, identity, tile: { ...tile, copy: { ...tile.copy, caption } }, width: rect.width };
    });

  /** Any tile kind and variant at any board-like size. */
  const anyTileArb: fc.Arbitrary<TileCase> = fc
    .tuple(
      brandIdentityArb(),
      fc.constantFrom(...KIND_VARIANTS),
      fc.integer({ max: 1520, min: 280 }),
      fc.integer({ max: 900, min: 220 }),
      fc.record({ body: brandLineArb(12), caption: brandLineArb(3), headline: brandLineArb(6) }),
      toneArb,
    )
    .map(([identity, { kind, variant }, width, height, copy, tone]) => ({ caption: copy.caption, height, identity, tile: tileOf(kind, variant, copy, tone), width }));

  const tileCaseArb = fc.oneof(boardTileArb, anyTileArb);
  const render = ({ height, identity, tile, width }: TileCase) => renderMoodboardTile({ assets: ASSETS, height, identity, scope: 'p', tile, width });

  it('places the caption slot under the headline slot', () => {
    fc.assert(
      fc.property(tileCaseArb, (tileCase) => {
        const { slots } = render(tileCase);
        const captionSlot = slots.find((slot) => slot.field === 'caption');
        const headlineSlot = slots.find((slot) => slot.field === 'headline');
        if (captionSlot && headlineSlot) expect(captionSlot.y).toBeGreaterThanOrEqual(headlineSlot.y + headlineSlot.height - 0.01);
      }),
    );
  });

  it('sets the caption verbatim, not upper-cased', () => {
    fc.assert(
      fc.property(tileCaseArb, (tileCase) => {
        // The card's front variant records the back card's slots without drawing it, so read what is drawn.
        for (const { attrs, text } of svgTexts(render(tileCase).markup)) {
          if (attrs.includes('data-field="caption"')) expect(rendersCopy(text, tileCase.caption), `${text} vs ${tileCase.caption}`).toBe(true);
        }
      }),
    );
  });
});

const LABEL = /^(display|heading|subhead|body|caption)( · \d+|…)$/i;

/** The texts of the type-scale rows, in order, read after each row label. */
function typeScaleRows(markup: string): string[] {
  const texts = svgTexts(markup);
  return texts.flatMap(({ text }, index) => {
    if (!LABEL.test(text)) return [];
    const next = texts[index + 1];
    return next && !LABEL.test(next.text) ? [next.text] : [''];
  });
}

const sameLine = (left: string, right: string) => left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();

describe('bug 3454fe7-a: type-scale rows never repeat a line', () => {
  it('sets three distinct lines when the identity offers two lines besides the headline', () => {
    // Short lines (at most three words) so a row never clips two different lines to the same text.
    const line = brandLineArb(3);
    fc.assert(
      fc.property(
        brandIdentityArb(),
        line,
        fc.option(line, { nil: undefined }),
        line,
        fc.array(line, { maxLength: 3 }),
        fc.integer({ max: 1520, min: 900 }),
        fc.integer({ max: 900, min: 420 }),
        (generated, headline, promise, positioning, phrases, width, height) => {
          const identity = structuredClone(generated);
          identity.positioning = positioning;
          identity.mission = positioning;
          // The model treats both as optional, so the test may leave them unset.
          identity.strategy = { ...identity.strategy, concept: undefined, promise } as unknown as typeof identity.strategy;
          identity.voice = { ...identity.voice, phrases };
          identity.productDetails = [];
          identity.products = [];
          // Candidate lines: the promise (the strategy promise unless it repeats the tagline, else the
          // mission) and the positioning, minus anything equal to the headline.
          const messagingPromise = [promise, positioning].find((value) => value?.trim() && !sameLine(value, identity.tagline)) ?? '';
          const candidates = [messagingPromise, positioning].filter((value) => value.trim() && !sameLine(value, headline)).map((value) => value.trim().toLocaleLowerCase());
          fc.pre(new Set(candidates).size >= 2);
          const tile = tileOf('type', 'scale', { body: 'Body copy', caption: 'Type scale', headline });
          const rows = typeScaleRows(renderMoodboardTile({ assets: ASSETS, height, identity, scope: 'p', tile, width }).markup).slice(0, 3);
          expect(rows).toHaveLength(3);
          const keys = rows.map((row) => row.trim().toLocaleLowerCase());
          expect(new Set(keys).size, rows.join(' | ')).toBe(3);
        },
      ),
    );
  });
});

/** Proof copy without digits and without the words of the old heading, so "Trusted by" can only come from the heading. */
const PROOF_WORDS = ['ships', 'faster', 'teams', 'Acme', 'Globex', 'every', 'release', 'quiet', 'bold', 'naïve', 'O’Reilly', '&', '<tag>'] as const;
const proofLineArb = (maxWords: number) => fc.array(fc.constantFrom(...PROOF_WORDS), { maxLength: maxWords, minLength: 1 }).map((words) => words.join(' '));

describe('bug 3454fe7-b: proof statements are never headed "Trusted by"', () => {
  it('heads a digit-free list with a phrase by its caption or "Proof"', () => {
    fc.assert(
      fc.property(
        brandIdentityArb(),
        fc.constantFrom(...MOODBOARD_TILE_VARIANTS.proof),
        proofLineArb(4),
        fc.array(proofLineArb(4), { maxLength: 4, minLength: 1 }),
        fc.oneof(fc.constant(''), proofLineArb(2)),
        fc.integer({ max: 2, min: 0 }),
        fc.integer({ max: 1200, min: 320 }),
        fc.integer({ max: 900, min: 260 }),
        (identity, variant, headline, bodyLines, caption, logoCount, width, height) => {
          const copy = { body: bodyLines.join('\n'), caption, headline };
          const items = [copy.headline, ...copy.body.split('\n')].map((item) => item.trim()).filter(Boolean).slice(0, 4);
          fc.pre(items.some((item) => /\s/.test(item)));
          const proofAssets = Array.from({ length: logoCount }, (_, index) => ({ id: `proof-${index}`, label: `Proof ${index}`, path: `data:image/svg+xml;base64,P${index}` }));
          const render = renderMoodboardTile({ assets: { ...ASSETS, proofAssets }, height, identity, scope: 'p', tile: tileOf('proof', variant, copy), width });
          const texts = svgTexts(render.markup).map(({ text }) => text);
          expect(texts.some((text) => sameLine(text, 'Trusted by'))).toBe(false);
          const heading = caption || 'Proof';
          expect(texts.some((text) => rendersCopy(text, heading)), `${heading} in ${texts.join(' | ')}`).toBe(true);
        },
      ),
    );
  });
});

// Found while checking 0028a44-b tile by tile; no past fix covers it.
describe('card tile: edit slots only for copy the tile draws', () => {
  // Bug on main: the card `front` variant builds the back of the card (and so
  // records headline, body and caption slots) and then drops that markup, so
  // the editor shows edit buttons below the tile for text that is never drawn.
  // Repro: General Translation, card/front 496×302: slots at y 305, 345 and 464.
  // Cause: src/lib/moodboardSvg.ts:521-522.
  it.fails('every slot of a front-only card draws its copy inside the tile', () => {
    fc.assert(fc.property(brandIdentityArb(), brandLineArb(4), brandLineArb(10), brandLineArb(3), (identity, headline, body, caption) => {
      const width = 496;
      const height = 302;
      const tile = tileOf('card', 'front', { body, caption, headline });
      const render = renderMoodboardTile({ assets: ASSETS, height, identity, scope: 'p', tile, width });
      for (const slot of render.slots) {
        expect(slot.y + slot.height).toBeLessThanOrEqual(height);
        expect(render.markup).toContain(`data-field="${slot.field}"`);
      }
    }), { numRuns: 25 });
  });
});
