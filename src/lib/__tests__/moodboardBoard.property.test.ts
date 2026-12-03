import { describe, expect, it } from 'vitest';

import { brandMessaging, brandProducts, brandProofStatements } from '../brandContent';
import type { BrandIdentity } from '../brandIdentity';
import { MOODBOARD_COMPOSITIONS } from '../moodboard';
import { defaultMoodboardTiles, type MoodboardTile } from '../moodboardBoard';
import { layoutMoodboard, renderMoodboardTile } from '../moodboardSvg';
import { brandIdentityArb, brandLineArb } from './arbitraries/brandIdentity';
import { fc } from './property';

/** Tiles whose headline is a brand line, so a board never prints it twice (the type pairing variant included). */
function isLineTile({ kind, variant }: Pick<MoodboardTile, 'kind' | 'variant'>): boolean {
  if (kind === 'type') return ['pairing', 'phrases', 'scale'].includes(variant);
  return ['billboard', 'cover', 'poster', 'social', 'statement', 'voice', 'web'].includes(kind);
}

const key = (line: string) => line.trim().toLocaleLowerCase();
const sameLine = (left: string, right: string) => key(left) === key(right);

/** The distinct brand lines a board can swap a repeated headline for. */
function brandLines(identity: BrandIdentity): Set<string> {
  const messaging = brandMessaging(identity);
  const pool = [identity.tagline, messaging.promise, ...messaging.phrases, ...brandProofStatements(identity), ...brandProducts(identity).map(({ summary }) => summary), identity.mission];
  return new Set(pool.filter((line): line is string => Boolean(line?.trim())).map(key));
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

/** Rendered text equals the copy, or is the copy clipped at a word with an ellipsis. */
function rendersCopy(rendered: string, copy: string): boolean {
  const expected = copy.trim().split(/\s+/).join(' ');
  return rendered === expected || (rendered.endsWith('…') && rendered.length > 1 && expected.startsWith(rendered.slice(0, -1)));
}

describe('bug 1694e3e-a: the type pairing tile sets its own de-duplicated copy', () => {
  it('gives line tiles, the pairing tile included, pairwise distinct headlines when there are enough brand lines', () => {
    fc.assert(
      fc.property(brandIdentityArb(), fc.constantFrom(...MOODBOARD_COMPOSITIONS), (identity, composition) => {
        const lines = defaultMoodboardTiles(identity, composition).filter(isLineTile).map(({ copy }) => copy.headline);
        fc.pre(brandLines(identity).size >= lines.length);
        expect(new Set(lines.map(key)).size, lines.join(' | ')).toBe(lines.length);
      }),
    );
  });

  it('prints the pairing tile\'s own headline and body', () => {
    fc.assert(
      fc.property(
        brandIdentityArb(),
        brandLineArb(4),
        brandLineArb(12),
        fc.integer({ max: 1520, min: 280 }),
        fc.integer({ max: 900, min: 240 }),
        (identity, headline, body, width, height) => {
          const tile: MoodboardTile = { assetId: '', copy: { body, caption: 'Type pairing', headline }, hidden: false, id: 'type', kind: 'type', span: 4, tone: 'paper', variant: 'pairing' };
          const texts = svgTexts(renderMoodboardTile({ assets: {}, height, identity, scope: 'p', tile, width }).markup);
          for (const [field, copy] of [['headline', headline], ['body', body]] as const) {
            const rendered = texts.filter(({ attrs }) => attrs.includes(`data-field="${field}"`));
            expect(rendered, field).toHaveLength(1);
            expect(rendersCopy(rendered[0]!.text, copy), `${rendered[0]!.text} vs ${copy}`).toBe(true);
          }
        },
      ),
    );
  });

  it('never sets another line tile\'s headline as the pairing sample on a default board', () => {
    const boardArb = fc
      .tuple(brandIdentityArb(), fc.constantFrom(...MOODBOARD_COMPOSITIONS))
      .filter(([identity, composition]) => defaultMoodboardTiles(identity, composition).some(({ kind, variant }) => kind === 'type' && variant === 'pairing'));
    fc.assert(
      fc.property(boardArb, ([identity, composition]) => {
        const placed = layoutMoodboard(identity, composition).tiles;
        const pairing = placed.find(({ tile }) => tile.kind === 'type' && tile.variant === 'pairing')!;
        // The display sample is the first text on the tile.
        const sample = svgTexts(renderMoodboardTile({ assets: {}, height: pairing.rect.height, identity, scope: 'p', tile: pairing.tile, width: pairing.rect.width }).markup)[0]!.text;
        fc.pre(!sample.endsWith('…'));
        const others = placed.filter(({ tile }) => tile !== pairing.tile && isLineTile(tile)).map(({ tile }) => tile.copy.headline);
        expect(others.filter((line) => sameLine(line, sample)), sample).toEqual([]);
      }),
      { numRuns: 60 },
    );
  });
});
