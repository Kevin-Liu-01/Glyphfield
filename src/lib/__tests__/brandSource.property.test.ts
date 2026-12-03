import { describe, expect, it } from 'vitest';

import { auditBrandHealth } from '../brandHealth';
import { createBrandIdentity, hydrateBrandIdentities, shortNameFromName } from '../brandIdentity';
import { applyBrandIdentitySource, validateBrandIdentitySource } from '../brandSource';
import { fc } from './property';

// Invariant SZ-02 in invariants/INVARIANTS.md (SZ-01 is in ownEntry.property.test.ts).

const nameArb = fc.string({ maxLength: 24 }).filter((name) => name.trim().length > 0);

describe('INV SZ-02: an identity the validator accepts can be loaded', () => {
  it('loads and audits an identity whose source has no shortName', () => {
    fc.assert(fc.property(nameArb, (name) => {
      const current = createBrandIdentity(name, 'brand-under-test');
      const edited = JSON.parse(JSON.stringify(current));
      delete edited.shortName;
      expect(validateBrandIdentitySource(edited).ok).toBe(true);
      const { identity } = applyBrandIdentitySource(current, edited, { mode: 'replace' });
      expect(() => auditBrandHealth(identity)).not.toThrow();
      const [loaded] = hydrateBrandIdentities(JSON.parse(JSON.stringify([identity]))).filter(({ id }) => id === 'brand-under-test');
      expect(loaded?.shortName).toBe(shortNameFromName(name));
    }), { numRuns: 25 });
  });
});
