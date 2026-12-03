import { describe, expect, it } from 'vitest';

import { trackingFor } from '../brandOutputKit';
import { MOODBOARD_COMPOSITIONS } from '../moodboard';
import { buildMoodboardSvg } from '../moodboardSvg';
import { brandIdentityArb } from './arbitraries/brandIdentity';
import { fc } from './property';

/** Identity letterSpacing in display "units", including values far outside the clamp. */
const letterSpacingArb = fc.oneof(
  fc.constant(undefined),
  fc.constantFrom(-3, -2, -1.4, -1, -0.5, 0, 0.5, 1, 2, 3),
  fc.double({ max: 12, min: -12, noNaN: true }),
);

describe('bug 0028a44-a: display tracking stays between -0.025em and 0 and eases off at small sizes', () => {
  it('keeps trackingFor within [-0.025 × size, 0] and at 0 up to 16 px', () => {
    fc.assert(
      fc.property(letterSpacingArb, fc.double({ max: 400, min: 0.5, noNaN: true }), (letterSpacing, fontSize) => {
        const tracking = trackingFor(fontSize, letterSpacing);
        // trackingFor rounds to 0.01 px.
        expect(tracking).toBeLessThanOrEqual(0);
        expect(tracking).toBeGreaterThanOrEqual(-0.025 * fontSize - 0.005);
        if (fontSize <= 16) expect(Math.abs(tracking)).toBe(0);
      }),
    );
  });

  it('never tracks moodboard text out, and tracks display text by at most -0.025em', () => {
    fc.assert(
      fc.property(
        brandIdentityArb(),
        fc.constantFrom(...MOODBOARD_COMPOSITIONS),
        fc.record({ Accent: letterSpacingArb, Body: letterSpacingArb, Code: letterSpacingArb, Display: letterSpacingArb }),
        (generated, composition, spacing) => {
          const identity = structuredClone(generated);
          identity.typography = identity.typography.map((role) => ({ ...role, letterSpacing: spacing[role.role] }));
          const svg = buildMoodboardSvg(identity, {}, composition);
          for (const [tag] of svg.matchAll(/<text\b[^>]*>/g)) {
            const size = Number(tag.match(/font-size="([\d.]+)"/)?.[1] ?? 0);
            const tracking = Number(tag.match(/letter-spacing="(-?[\d.]+)"/)?.[1] ?? 0);
            if (!size) continue;
            // Attributes are rounded to 0.1 px.
            expect(tracking, tag).toBeLessThanOrEqual(0);
            expect(tracking, tag).toBeGreaterThanOrEqual(-0.025 * size - 0.05);
          }
        },
      ),
      { numRuns: 25 },
    );
  });
});
