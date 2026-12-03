import { describe, expect, it } from 'vitest';

import { BRAND_ELEMENTS, createBrandElementSettings } from '../brandElements';
import { brandIdentityArb } from './arbitraries/brandIdentity';
import { fc } from './property';

const notebookCover = BRAND_ELEMENTS.find(({ id }) => id === 'notebook-cover')!;

describe('bug 0344cd0-b: the notebook cover never sets a one-letter short name', () => {
  // Basement's built-in copy sets its own art-directed headline ("BSMNT"), so it is left out.
  const identityArb = brandIdentityArb({ colors: false, samples: false }).filter(({ id }) => id !== 'basement');

  it('uses the short name when it is longer than one character, otherwise the full name', () => {
    fc.assert(fc.property(identityArb, (identity) => {
      const { headline } = createBrandElementSettings(notebookCover, identity);
      expect(headline).toBe(identity.shortName.length > 1 ? identity.shortName : identity.name);
    }));
  });
});
