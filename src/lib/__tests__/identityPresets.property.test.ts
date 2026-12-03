import { describe, expect, it } from 'vitest';

import { brandFontAssets, brandTypographyRole } from '../brandIdentity';
import { builtInIdentityArb } from './arbitraries/brandIdentity';
import { fc } from './property';

const ROLES = ['Display', 'Body', 'Accent', 'Code'] as const;

describe('bug f506a2d-a: built-in identities set every type role in a bundled font file', () => {
  it('resolves each of the four roles to a local font file', () => {
    fc.assert(
      fc.property(builtInIdentityArb, fc.constantFrom(...ROLES), (identity, role) => {
        expect(identity.typography.map((entry) => entry.role)).toContain(role);
        const fontId = brandTypographyRole(identity, role).fontId;
        const font = brandFontAssets(identity).find(({ id }) => id === fontId);
        expect(font, `${identity.id} ${role} ${fontId}`).toBeDefined();
        expect(font!.path).toMatch(/^\/fonts\/[^?#]+\.(?:otf|ttf|woff2)$/);
        expect(font!.path).not.toMatch(/^https?:/);
      }),
      { numRuns: 60 },
    );
  });
});
