import { describe, expect, it } from 'vitest';

import { ANIMATION_STARTER_IDS, buildAnimationStarter } from '../animationStarters';
import { brandIdentityArb } from './arbitraries/brandIdentity';
import { fc } from './property';

describe('bug 52ef84d: brand animation starters use grain-free material fields', () => {
  it('sets material grain to 0 on the sequence background, the shader settings and every frame', () => {
    fc.assert(
      fc.property(brandIdentityArb(), fc.constantFrom(...ANIMATION_STARTER_IDS), fc.boolean(), (identity, starterId, hasLogo) => {
        let next = 0;
        const pack = buildAnimationStarter({ createId: () => `id-${next++}`, hasLogo, identity, starterId });
        expect(pack.sequenceBackground.materialSettings.grain).toBe(0);
        expect(pack.settings.shaderSettings?.grain).toBe(0);
        for (const [id, frame] of Object.entries(pack.frameSettings)) {
          expect(frame.background.materialSettings?.grain ?? 0, id).toBe(0);
        }
      }),
    );
  });
});
