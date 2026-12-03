import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import BrandSystemDiagram from '@/components/BrandSystemDiagram';
import type { BrandIdentity } from '@/lib/brandIdentity';
import { brandPalette, contrastRatio } from '@/lib/brandOutputKit';
import { mixHexColors } from '@/lib/color';
import { brandIdentityArb, brandLineArb } from '@/lib/__tests__/arbitraries/brandIdentity';
import { fc } from '@/lib/__tests__/property';

const FORBIDDING = ['connected workflow boxes', 'diagram boxes or lines', 'flowcharts'] as const;

/** A rule sentence, sometimes naming a forbidden diagram form in any letter case. */
const ruleArb = fc.oneof(
  { arbitrary: brandLineArb(6), weight: 3 },
  {
    arbitrary: fc
      .tuple(brandLineArb(3), fc.constantFrom(...FORBIDDING), fc.constantFrom('lower', 'upper', 'title'))
      .map(([lead, phrase, letterCase]) => `${lead} never ${letterCase === 'upper' ? phrase.toUpperCase() : letterCase === 'title' ? phrase.replace(/\b\w/g, (c) => c.toUpperCase()) : phrase}.`),
    weight: 1,
  },
);

const identityArb: fc.Arbitrary<BrandIdentity> = fc
  .tuple(brandIdentityArb({ copy: false, samples: false }), fc.option(fc.array(ruleArb, { maxLength: 3 }), { nil: undefined }), fc.option(fc.array(ruleArb, { maxLength: 3 }), { nil: undefined }), fc.option(ruleArb, { nil: undefined }))
  .map(([identity, rules, prohibited, imageDirection]) => ({
    ...identity,
    dossier: { ...identity.dossier, prohibited: prohibited ?? identity.dossier.prohibited },
    graphicSystem: { ...identity.graphicSystem, imageDirection: imageDirection ?? identity.graphicSystem.imageDirection, rules: rules ?? identity.graphicSystem.rules },
  }));

function forbidsConnectors(identity: BrandIdentity): boolean {
  const text = [...(identity.graphicSystem?.rules ?? []), ...(identity.dossier?.prohibited ?? []), identity.graphicSystem?.imageDirection ?? ''].join(' ').toLocaleLowerCase();
  return FORBIDDING.some((phrase) => text.includes(phrase));
}

describe('bug eb48aab-d: the system diagram respects rules against connectors and keeps them visible', () => {
  it('omits connectors when the identity forbids them and draws visible ones otherwise', () => {
    fc.assert(
      fc.property(identityArb, (identity) => {
        const markup = renderToStaticMarkup(<BrandSystemDiagram identity={identity} />);
        // Connectors run from the input column (x 284) or the core's right edge (x 588).
        const connectors = [...markup.matchAll(/<path d="M(?:284|588) [^"]*" fill="none" stroke="([^"]+)" stroke-opacity="0.75" stroke-width="1.5"/g)].map(([, stroke]) => stroke!);
        if (forbidsConnectors(identity)) {
          expect(markup).toContain('data-connectors="false"');
          expect(connectors).toEqual([]);
          return;
        }
        expect(markup).toContain('data-connectors="true"');
        expect(connectors).toHaveLength(6);
        const { ink, paper } = brandPalette(identity);
        const quiet = mixHexColors(ink, paper, 0.42);
        for (const stroke of connectors) {
          expect(contrastRatio(stroke, paper) >= 2 || stroke === quiet, `${stroke} on ${paper}`).toBe(true);
        }
      }),
      { numRuns: 60 },
    );
  });
});
