import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { retainedProjectWorkspaceIdentities } from '@/components/StudioApp';
import type { BrandIdentity } from '@/lib/brandIdentity';
import { builtInIdentityArb } from '@/lib/__tests__/arbitraries/brandIdentity';
import { fc } from '@/lib/__tests__/property';

vi.mock('gt-next', () => ({
  T: ({ children }: { children: ReactNode }) => children,
  useGT: () => (message: string) => message,
}));

const idArb = fc.string({ maxLength: 6, minLength: 1 }).map((suffix) => `project-${suffix}`);

const scenarioArb = fc
  .uniqueArray(idArb, { maxLength: 7, minLength: 1 })
  .chain((ids) => {
    // Ids that are not (or no longer) in the identity list: closed, deleted or stale tabs.
    const knownOrStale = fc.oneof(fc.constantFrom(...ids), idArb);
    return fc.record({
      active: fc.option(knownOrStale, { nil: undefined }),
      identities: fc.tuple(...ids.map((id) => builtInIdentityArb.map((identity): BrandIdentity => ({ ...identity, id })))),
      // Tab and warm lists never repeat an id.
      open: fc.uniqueArray(knownOrStale, { maxLength: 9 }),
      warm: fc.uniqueArray(knownOrStale, { maxLength: 9 }),
    });
  })
  .chain((scenario) => fc.record({
    openReordered: fc.shuffledSubarray(scenario.open, { maxLength: scenario.open.length, minLength: scenario.open.length }),
    scenario: fc.constant(scenario),
    warmReordered: fc.shuffledSubarray(scenario.warm, { maxLength: scenario.warm.length, minLength: scenario.warm.length }),
  }));

describe('bug 7f99591-v: retained project workspaces follow identity order, not tab order', () => {
  it('is the subsequence of identities that are open and warm or active, whatever order the tabs are in', () => {
    fc.assert(fc.property(scenarioArb, ({ openReordered, scenario, warmReordered }) => {
      const { active, identities, open, warm } = scenario;
      const expected = identities.filter(({ id }) => open.includes(id) && (warm.includes(id) || id === active));

      const retained = retainedProjectWorkspaceIdentities(identities, open, warm, active);
      expect(retained).toHaveLength(expected.length);
      // The same objects, in the same order: a remount would show up as a new or moved entry.
      retained.forEach((identity, index) => expect(identity).toBe(expected[index]));

      const reordered = retainedProjectWorkspaceIdentities(identities, openReordered, warmReordered, active);
      expect(reordered).toHaveLength(retained.length);
      reordered.forEach((identity, index) => expect(identity).toBe(retained[index]));
    }));
  });
});
