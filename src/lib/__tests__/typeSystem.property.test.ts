import { describe, expect, it } from 'vitest';

import type { BrandIdentity, BrandTypeScale, BrandTypography } from '../brandIdentity';
import { BRAND_TYPE_STEPS } from '../brandTokens';
import { recommendedLetterSpacing, roleTypeStep, rolesOffTracking, TYPE_ROLES, TYPE_SCALE_RATIOS, typographyGuidance } from '../typeSystem';
import { builtInIdentityArb } from './arbitraries/brandIdentity';
import { fc } from './property';

type Role = BrandTypography['role'];

const typeScaleArb: fc.Arbitrary<BrandTypeScale | undefined> = fc.option(
  fc.record(
    {
      basePx: fc.oneof(fc.constantFrom(12, 14, 16, 18), fc.double({ max: 24, min: 10, noNaN: true })),
      ratio: fc.oneof(fc.constantFrom(...TYPE_SCALE_RATIOS.map(({ value }) => value)), fc.double({ max: 1.8, min: 1.067, noNaN: true })),
      roleSteps: fc.dictionary(fc.constantFrom(...TYPE_ROLES), fc.constantFrom(...BRAND_TYPE_STEPS.map(({ name }) => name)), { maxKeys: 4 }),
    },
    { requiredKeys: ['basePx', 'ratio'] },
  ),
  { nil: undefined },
);

/** Tracking in em around every threshold of the spacing rule, or unset (the role default). */
const trackingEmArb = fc.option(
  fc.oneof(
    fc.constantFrom(-0.06, -0.04, -0.036, -0.035, -0.03, -0.02, -0.011, -0.01, -0.008, -0.006, -0.005, -0.004, 0, 0.004, 0.006, 0.01, 0.011, 0.02, 0.03, 0.04),
    fc.double({ max: 0.05, min: -0.08, noNaN: true }),
  ),
  { nil: undefined },
);

/** A built-in identity with a generated scale and per-role tracking, set in px at each role's scale size. */
const identityArb: fc.Arbitrary<BrandIdentity> = fc
  .tuple(builtInIdentityArb, typeScaleArb, fc.record({ Accent: trackingEmArb, Body: trackingEmArb, Code: trackingEmArb, Display: trackingEmArb }))
  .map(([identity, typeScale, tracking]) => {
    const scaled = typeScale ? { ...identity, typeScale } : (({ typeScale: _unused, ...rest }) => rest as BrandIdentity)(identity);
    return {
      ...scaled,
      typography: TYPE_ROLES.map((role) => {
        const entry = identity.typography.find((font) => font.role === role) ?? { ...identity.typography[0]!, role };
        const em = tracking[role];
        const { letterSpacing: _unset, ...rest } = entry;
        return em === undefined ? rest : { ...rest, letterSpacing: Math.round(em * roleTypeStep(scaled, role).px * 100) / 100 };
      }),
    };
  });

/** "Apply recommended tracking": every role off the rule takes the recommended value. */
function applyRecommendedTracking(identity: BrandIdentity): BrandIdentity {
  const off = new Set(rolesOffTracking(identity));
  return {
    ...identity,
    typography: identity.typography.map((entry) => (off.has(entry.role) ? { ...entry, letterSpacing: recommendedLetterSpacing(identity, entry.role) } : entry)),
  };
}

/** Roles with a role tracking finding (`Display-tracking-loose`, `Body-tracking`, …). */
function rolesWithTrackingGuidance(identity: BrandIdentity): Set<Role> {
  return new Set(typographyGuidance(identity).flatMap(({ id }) => {
    const match = /^(Display|Body|Accent|Code)-tracking(?:-positive|-loose|-tight)?$/.exec(id);
    return match ? [match[1] as Role] : [];
  }));
}

describe('bug 1412da9: one "Apply recommended tracking" pass clears every tracking finding', () => {
  it('flags exactly the roles that break the spacing rule', () => {
    fc.assert(
      fc.property(identityArb, (identity) => {
        expect([...rolesWithTrackingGuidance(identity)].sort()).toEqual([...rolesOffTracking(identity)].sort());
      }),
    );
  });

  it('leaves no role off the rule and no role tracking finding after one pass', () => {
    fc.assert(
      fc.property(identityArb, (identity) => {
        const fixed = applyRecommendedTracking(identity);
        expect(rolesOffTracking(fixed)).toEqual([]);
        expect([...rolesWithTrackingGuidance(fixed)]).toEqual([]);
      }),
    );
  });

  // Bug on main: General Translation with Code letterSpacing -0.1 px (-0.0083em at its 12 px size)
  // shows "Code-tracking-negative", yet rolesOffTracking is [] so Apply recommended tracking neither
  // appears nor clears it: rolesOffTracking flags Code only beyond ±0.01em (typeSystem.ts:118) while
  // roleGuidance warns below -0.005em (typeSystem.ts:130).
  it.fails('leaves no tracking finding of any kind after one pass', () => {
    fc.assert(
      fc.property(identityArb, (identity) => {
        const ids = typographyGuidance(applyRecommendedTracking(identity)).map(({ id }) => id);
        expect(ids.filter((id) => id.includes('tracking'))).toEqual([]);
      }),
    );
  });
});
