/**
 * Brand identity arbitraries (owned by lane C). Each value starts from a real
 * built-in identity, so every field the renderers expect is present, then
 * replaces the copy, palette and sample fields that bugs have depended on.
 *
 * Kept to plain spreads and structuredClone (no brandIdentity helpers) so the
 * same file also runs on old parent commits when a property is proved there.
 */
import { BUILT_IN_BRAND_IDENTITIES } from '@/lib/identityPresets';
import type { BrandIdentity } from '@/lib/brandIdentity';

import { fc } from '../property';

const WORDS = [
  'build', 'brand', 'faster', 'ship', 'teams', 'global', 'every', 'language', 'design', 'system', 'type', 'colour',
  'payments', 'cloud', 'agents', 'trusted', 'by', 'the', 'one', 'place', 'for', 'work', 'quiet', 'bold', 'signal',
  'Ünïcödé', '東京', 'naïve', 'O’Reilly', '“quoted”', '&', '<tag>', '42%', '3×', '—',
] as const;

/** A line of 1–`maxWords` words, sometimes with odd characters. */
export function brandLineArb(maxWords = 8): fc.Arbitrary<string> {
  return fc.array(fc.constantFrom(...WORDS), { maxLength: maxWords, minLength: 1 }).map((words) => words.join(' '));
}

/** Copy that may also be empty or whitespace, for fields that are optional in practice. */
export function brandLineOrBlankArb(maxWords = 8): fc.Arbitrary<string> {
  return fc.oneof({ arbitrary: brandLineArb(maxWords), weight: 6 }, { arbitrary: fc.constantFrom('', ' ', ' '), weight: 1 });
}

export const brandHexArb: fc.Arbitrary<string> = fc
  .tuple(fc.integer({ max: 255, min: 0 }), fc.integer({ max: 255, min: 0 }), fc.integer({ max: 255, min: 0 }))
  .map(([red, green, blue]) => `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase()}`);

export const builtInIdentityArb: fc.Arbitrary<BrandIdentity> = fc
  .constantFrom(...BUILT_IN_BRAND_IDENTITIES)
  .map((identity) => structuredClone(identity) as BrandIdentity);

export type BrandIdentityArbOptions = {
  /** Replace palette hexes with generated ones (keeps ids, names and roles). Default true. */
  colors?: boolean;
  /** Replace tagline, mission, positioning, promise-like copy and voice lines. Default true. */
  copy?: boolean;
  /** Replace sample person, event and code. Default true. */
  samples?: boolean;
  /**
   * Only identities that pass `validateBrandIdentitySource(identity, 'full')`.
   * The default also generates blank voice-example lines, which full
   * validation rejects but older data and the book renderers must survive.
   */
  valid?: boolean;
};

/**
 * A built-in identity with generated copy, palette and samples. Fields not
 * listed here keep the built-in's values, so logos, fonts and art direction
 * stay valid.
 */
export function brandIdentityArb(options: BrandIdentityArbOptions = {}): fc.Arbitrary<BrandIdentity> {
  const { colors = true, copy = true, samples = true, valid = false } = options;
  return fc
    .record({
      base: builtInIdentityArb,
      customers: fc.array(brandLineArb(3), { maxLength: 6 }),
      event: fc.record({ date: brandLineArb(3), location: brandLineArb(3), name: brandLineOrBlankArb(4) }),
      examples: fc.array(fc.record({ avoid: brandLineArb(), context: brandLineArb(4), write: valid ? brandLineArb() : brandLineOrBlankArb() }), { maxLength: 5 }),
      hexes: fc.array(brandHexArb, { maxLength: 8, minLength: 8 }),
      mission: brandLineArb(14),
      name: brandLineArb(3),
      person: fc.record({ name: brandLineOrBlankArb(3), role: brandLineArb(3) }),
      phrases: fc.array(brandLineArb(), { maxLength: 6 }),
      positioning: brandLineArb(16),
      proof: fc.array(brandLineArb(), { maxLength: 6 }),
      shortName: fc.oneof(brandLineArb(1), fc.constantFrom('A', 'G', 'x')),
      snippet: brandLineOrBlankArb(10),
      tagline: brandLineArb(8),
      avoid: fc.array(brandLineArb(), { maxLength: 6 }),
    })
    .map((generated) => {
      const identity = generated.base;
      if (copy) {
        identity.name = generated.name;
        identity.shortName = generated.shortName;
        identity.tagline = generated.tagline;
        identity.mission = generated.mission;
        identity.positioning = generated.positioning;
        identity.proof = generated.proof;
        identity.customers = generated.customers;
        identity.voice = { ...identity.voice, avoid: generated.avoid, examples: generated.examples, phrases: generated.phrases };
      }
      if (colors) {
        identity.colors = identity.colors.map((color, index) => ({ ...color, hex: generated.hexes[index % generated.hexes.length] }));
      }
      if (samples) {
        identity.samples = {
          ...identity.samples,
          code: { label: 'brand.ts', snippet: generated.snippet },
          event: { ...identity.samples?.event, ...generated.event },
          person: { ...(identity.samples as { person?: object } | undefined)?.person, ...generated.person },
        } as BrandIdentity['samples'];
      }
      return identity;
    });
}
