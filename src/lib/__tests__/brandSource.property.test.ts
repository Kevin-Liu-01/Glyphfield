import { describe, expect, it } from 'vitest';

import { auditBrandHealth } from '../brandHealth';
import { createBrandIdentity, hydrateBrandIdentities, normalizeBrandIdentity, shortNameFromName } from '../brandIdentity';
import { applyBrandIdentitySource, validateBrandIdentitySource } from '../brandSource';
import { colorToolSource, colorWorkingState, parseColorToolSource } from '../colorToolSource';
import { fc } from './property';

// Invariants SZ-02, SZ-10 and SZ-11 in invariants/INVARIANTS.md (SZ-01 is in
// ownEntry.property.test.ts). SZ-10 and SZ-11 are exhaustive over the built-in identities.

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

describe('INV SZ-10: the color tokens source round trips', () => {
  it('reproduces its own source for every built-in identity', () => {
    for (const identity of hydrateBrandIdentities(null)) {
      const state = colorWorkingState(identity);
      const once = parseColorToolSource(state, JSON.parse(JSON.stringify(colorToolSource(state))));
      expect(colorToolSource(once), identity.id).toEqual(colorToolSource(state));
    }
  });
});

describe('INV SZ-11: applying an identity to itself is a fixed point', () => {
  it('settles after one replace, and normalizing twice equals normalizing once', () => {
    for (const identity of [...hydrateBrandIdentities(null), createBrandIdentity('Acme', 'acme')]) {
      const once = applyBrandIdentitySource(identity, JSON.parse(JSON.stringify(identity)), { mode: 'replace' }).identity;
      const twice = applyBrandIdentitySource(once, JSON.parse(JSON.stringify(once)), { mode: 'replace' }).identity;
      expect(twice, identity.id).toEqual(once);
      expect(normalizeBrandIdentity(normalizeBrandIdentity(identity)), identity.id).toEqual(normalizeBrandIdentity(identity));
    }
  });
});
