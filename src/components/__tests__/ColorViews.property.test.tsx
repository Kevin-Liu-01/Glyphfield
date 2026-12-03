import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { ColorActionsContext, ScalesView, type ColorActions } from '@/components/tools/color/ColorViews';
import { ColorStoreContext } from '@/components/tools/color/colorStore';
import { createLiveStore } from '@/hooks/useLiveStore';
import { colorContrastRatio } from '@/lib/color';
import { brandIdentityArb } from '@/lib/__tests__/arbitraries/brandIdentity';
import { fc } from '@/lib/__tests__/property';

vi.mock('gt-next', () => ({ T: ({ children }: { children: ReactNode }) => children, useGT: () => (text: string) => text }));

const noop = () => undefined;
const ACTIONS: ColorActions = {
  balanceProportions: noop,
  beginEdit: noop,
  commit: noop,
  fixPairing: noop,
  normalizeProportions: noop,
  openPopover: noop,
  preview: noop,
  removePairing: noop,
  selectColor: noop,
  selectRole: noop,
  setPairingUsage: noop,
  setProportion: noop,
  togglePairing: noop,
};

/** The label colour the fix intends: whichever of white and near-black contrasts more (white on a tie). */
function readableLabel(background: string): string {
  return colorContrastRatio(background, '#FFFFFF') >= colorContrastRatio(background, '#111111') ? '#FFFFFF' : '#111111';
}

describe('bug bf6ffb9-a: scale step labels pick the more readable of white and near-black', () => {
  it('labels every scale step with the higher-contrast text colour', () => {
    fc.assert(
      fc.property(brandIdentityArb({ copy: false, samples: false }), (identity) => {
        const store = createLiveStore({ colors: identity.colors, ...(identity.colorSystem ? { colorSystem: identity.colorSystem } : {}), opacity: {} });
        const markup = renderToStaticMarkup(
          <ColorStoreContext.Provider value={store}>
            <ColorActionsContext.Provider value={ACTIONS}>
              <ScalesView selectedId={identity.colors[0]!.id} />
            </ColorActionsContext.Provider>
          </ColorStoreContext.Provider>,
        );
        const swatches = [...markup.matchAll(/style="background-color:(#[0-9A-Fa-f]{6});color:(#[0-9A-Fa-f]{6})"/g)];
        expect(swatches.length).toBeGreaterThan(0);
        for (const [, background, color] of swatches) {
          expect(color!.toUpperCase(), background).toBe(readableLabel(background!));
        }
      }),
      { numRuns: 50 },
    );
  });
});
