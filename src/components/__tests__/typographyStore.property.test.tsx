// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useFontAxes } from '@/components/tools/typography/typographyStore';
import type { FontAxis } from '@/lib/fontAxes';
import { fc } from '@/lib/__tests__/property';

/** Each loadFontAxes call waits until the test settles it. */
const pending = vi.hoisted(() => new Map<string, Array<(axes: FontAxis[] | null) => void>>());

vi.mock('@/lib/fontAxes', () => ({
  loadFontAxes: (path: string) => new Promise<FontAxis[] | null>((resolve) => {
    pending.set(path, [...(pending.get(path) ?? []), resolve]);
  }),
}));

const axisArb: fc.Arbitrary<FontAxis> = fc.record({
  default: fc.integer({ max: 1000, min: 0 }),
  max: fc.integer({ max: 1000, min: 0 }),
  min: fc.integer({ max: 1000, min: 0 }),
  tag: fc.constantFrom('wght', 'opsz', 'slnt', 'wdth', 'ital'),
});

/** An axes array (empty for a static font) or null for an unreadable file. */
const outcomeArb = fc.oneof(fc.constant(null), fc.array(axisArb, { maxLength: 3 }));
const pathArb = fc.constantFrom('/fonts/brands/a.woff2', '/fonts/brands/b.ttf', '/fonts/c.otf', 'data:font/woff2;base64,AAAA');

function settle(path: string, outcome: FontAxis[] | null) {
  for (const resolve of pending.get(path) ?? []) resolve(outcome);
  pending.delete(path);
}

describe('bug 8d96e6e-c: font axes tell loading apart from an unreadable file', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    pending.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is undefined until the read settles, then exactly its outcome; null with no path', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ outcome: outcomeArb, path: fc.oneof({ arbitrary: pathArb, weight: 4 }, { arbitrary: fc.constantFrom(undefined, ''), weight: 1 }) }), { maxLength: 4, minLength: 1 }),
        async (steps) => {
          pending.clear();
          const host = document.createElement('div');
          document.body.append(host);
          const root = createRoot(host);
          let latest: FontAxis[] | null | undefined = 'unrendered' as never;
          function Probe({ path }: { path: string | undefined }) {
            latest = useFontAxes(path);
            return null;
          }
          try {
            const settled: { outcome?: FontAxis[] | null; path?: string } = {};
            for (const { outcome, path } of steps) {
              act(() => root.render(<Probe path={path} />));
              if (!path) {
                expect(latest).toBeNull();
                continue;
              }
              // A path already read keeps its result; a new path reads as loading, never as unreadable.
              if (settled.path === path) {
                expect(latest).toEqual(settled.outcome);
                continue;
              }
              expect(latest).toBeUndefined();
              await act(async () => {
                settle(path, outcome);
                await Promise.resolve();
              });
              expect(latest).toEqual(outcome);
              Object.assign(settled, { outcome, path });
            }
          } finally {
            act(() => root.unmount());
            host.remove();
          }
        },
      ),
      { numRuns: 25 },
    );
  });
});
