// @vitest-environment happy-dom

import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import BrandSettingsStudio from '@/components/BrandSettingsStudio';
import type { BrandIdentity } from '@/lib/brandIdentity';
import { applyBrandIdentitySource, BrandSourceValidationError, validateBrandIdentitySource, type BrandSourceIssue } from '@/lib/brandSource';
import { STUDIO_TOOLS } from '@/lib/studioCatalog';
import { brandHexArb, brandIdentityArb, brandLineArb } from '@/lib/__tests__/arbitraries/brandIdentity';
import { fc } from '@/lib/__tests__/property';

// The Browser API lives in BrandSettingsStudio itself; its panels are not under test.
vi.mock('gt-next', () => ({ T: ({ children }: { children: ReactNode }) => children, useGT: () => (text: string) => text }));
vi.mock('@/components/BrandIdentityAgentPanel', () => ({ default: () => null }));
vi.mock('@/components/BrandIdentityEditors', () => ({
  AssetsSection: () => null, ColorSection: () => null, DirectionSection: () => null, StrategyVoiceSection: () => null, SystemSection: () => null, TypographySection: () => null,
}));
vi.mock('@/components/BrandIdentityFrontPage', () => ({ default: () => null }));
vi.mock('@/components/BrandIdentityHealthPanel', () => ({ default: () => null }));
vi.mock('@/components/BrandIdentityKitPanel', () => ({ default: () => null }));
vi.mock('@/components/ExportPreview', () => ({ default: () => null }));
vi.mock('@/components/LabWorkspace', () => ({ StudioSidebar: () => null }));
vi.mock('@/components/SourceCodeDrawer', () => ({ default: () => null }));
vi.mock('@/components/StudioFileMenu', () => ({ default: () => null }));
vi.mock('@/components/StudioToolHeader', () => ({ default: () => null }));
vi.mock('@/components/ThemeAwareBrandMark', () => ({ default: () => null }));

const identityTool = STUDIO_TOOLS.find(({ id }) => id === 'identity')!;

type ValidateResult = { issues: BrandSourceIssue[]; ok: boolean };

/** Mount the Brand identity tool on `identity` and call identity.validate through the Browser API. */
async function validateThroughStudio(identity: BrandIdentity, patch: unknown): Promise<ValidateResult> {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<BrandSettingsStudio hasPendingChanges={false} identity={identity} onChange={() => undefined} tool={identityTool} />);
  });
  try {
    const studio = window.glyphfield?.studio;
    expect(studio?.activeTool()).toBe('identity');
    return await studio!.invoke('identity.validate', { identity: patch }) as ValidateResult;
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
}

/** What identity.apply does with the same patch: its warnings, or the issues it refuses with. */
function applyOutcome(identity: BrandIdentity, patch: unknown): ValidateResult {
  try {
    return { issues: applyBrandIdentitySource(identity, patch).warnings, ok: true };
  } catch (error) {
    if (error instanceof BrandSourceValidationError) return { issues: error.issues, ok: false };
    throw error;
  }
}

/**
 * Patches that are valid on their own but may break after the merge: colour
 * pairings and typography roles that name colours or fonts the active identity
 * lacks, and new colour records with only their merge key.
 */
function patchArb(identity: BrandIdentity): fc.Arbitrary<Record<string, unknown>> {
  const ownColors = identity.colors.map(({ id }) => id);
  const colorIdArb = fc.oneof({ arbitrary: fc.constantFrom(...ownColors), weight: 4 }, { arbitrary: fc.constant('ghost-color'), weight: 1 });
  const ownFonts = (identity.fonts ?? []).map(({ id }) => id);
  const fontIdArb = ownFonts.length > 0
    ? fc.oneof({ arbitrary: fc.constantFrom(...ownFonts), weight: 4 }, { arbitrary: fc.constant('ghost-font'), weight: 1 })
    : fc.constant('ghost-font');
  const recolorArb = fc.record({ hex: brandHexArb, id: fc.constantFrom(...ownColors) });
  // Plain edits that merge cleanly, so validate's accepting side is exercised too.
  const cleanArb = fc.record({ colors: fc.array(recolorArb, { maxLength: 2, minLength: 1 }), tagline: brandLineArb(6) }, { requiredKeys: [] });
  const mixedArb = fc.record({
    colorPairings: fc.array(fc.oneof(
      { arbitrary: fc.record({ background: colorIdArb, foreground: colorIdArb, usage: brandLineArb(4) }), weight: 4 },
      { arbitrary: fc.record({ background: colorIdArb, foreground: colorIdArb }), weight: 1 },
    ), { maxLength: 2, minLength: 1 }),
    colors: fc.array(fc.oneof(
      { arbitrary: recolorArb, weight: 3 },
      // A new record with only its merge key: fine as a patch, incomplete once merged.
      { arbitrary: fc.record({ id: fc.constant('ghost-color') }), weight: 1 },
      { arbitrary: fc.record({ hex: brandHexArb, id: fc.constant('ghost-color'), name: fc.constant('Ghost'), role: fc.constant('Test colour') }), weight: 1 },
    ), { maxLength: 2, minLength: 1 }),
    tagline: brandLineArb(6),
    typography: fc.array(fc.record({ fontId: fontIdArb, role: fc.constantFrom('Display', 'Body', 'Accent', 'Code') }), { maxLength: 2, minLength: 1 }),
  }, { requiredKeys: [] });
  return fc.oneof({ arbitrary: cleanArb, weight: 1 }, { arbitrary: mixedArb, weight: 2 });
}

// Active identities that pass full validation, so a refusal comes from the patch and the merge.
const caseArb = brandIdentityArb({ valid: true })
  .filter((identity) => validateBrandIdentitySource(identity, 'full').ok)
  .chain((identity) => fc.tuple(fc.constant(identity), patchArb(identity)));

describe('bug 422be73-d: identity.validate agrees with identity.apply on the active identity', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('is ok exactly when apply accepts the patch, with the same issues', async () => {
    await fc.assert(fc.asyncProperty(caseArb, async ([identity, patch]) => {
      const expected = applyOutcome(identity, patch);
      const validated = await validateThroughStudio(identity, patch);
      expect(validated.ok).toBe(expected.ok);
      expect(validated.issues).toEqual(expected.issues);
    }), { numRuns: 25 });
  });
});
