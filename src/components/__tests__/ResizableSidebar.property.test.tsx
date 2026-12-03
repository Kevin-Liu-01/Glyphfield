// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ResizableSidebar from '@/components/ResizableSidebar';
import { fc } from '@/lib/__tests__/property';

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** Which storage operations throw, by call order. Calls past the end of a schedule repeat its last entry. */
type StorageFaults = { blockedAccess: boolean[]; getItem: boolean[]; setItem: boolean[] };

function installStorage(faults: StorageFaults) {
  const values = new Map<string, string>();
  const calls = { access: 0, getItem: 0, setItem: 0 };
  const failsAt = (schedule: boolean[], call: number) => schedule[Math.min(call, schedule.length - 1)] ?? false;
  const storage = {
    getItem: (key: string) => {
      if (failsAt(faults.getItem, calls.getItem++)) throw new DOMException('Storage is unavailable', 'SecurityError');
      return values.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (failsAt(faults.setItem, calls.setItem++)) throw new DOMException('Storage is full', 'QuotaExceededError');
      values.set(key, value);
    },
  };
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    if (failsAt(faults.blockedAccess, calls.access++)) throw new DOMException('Storage is blocked', 'SecurityError');
    return storage as unknown as Storage;
  });
}

type Action = { key: 'ArrowLeft' | 'ArrowRight' | 'End' | 'Home'; shift: boolean; type: 'key' } | { type: 'toggle' };

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.record({ key: fc.constantFrom('ArrowLeft' as const, 'ArrowRight' as const, 'End' as const, 'Home' as const), shift: fc.boolean(), type: fc.constant('key' as const) }),
  fc.constant<Action>({ type: 'toggle' }),
);

const scheduleArb = fc.array(fc.boolean(), { maxLength: 6, minLength: 1 });

const scenarioArb = fc.record({
  actions: fc.array(actionArb, { maxLength: 8 }),
  defaultWidth: fc.integer({ max: 900, min: 40 }),
  edge: fc.constantFrom('left' as const, 'right' as const),
  faults: fc.record({ blockedAccess: scheduleArb, getItem: scheduleArb, setItem: scheduleArb }),
  minWidth: fc.integer({ max: 400, min: 100 }),
  span: fc.integer({ max: 400, min: 0 }),
});

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The width a resize key leaves, given the edge the handle sits on. Collapsed sidebars ignore keys. */
function widthAfterKey(width: number, action: Extract<Action, { type: 'key' }>, edge: 'left' | 'right', minWidth: number, maxWidth: number): number {
  const step = action.shift ? 32 : 8;
  const grow = edge === 'left' ? -step : step;
  const next = action.key === 'Home' ? minWidth
    : action.key === 'End' ? maxWidth
      : action.key === 'ArrowRight' ? width + grow : width - grow;
  return clamp(next, minWidth, maxWidth);
}

function expectSidebar(container: HTMLElement, width: number, collapsed: boolean) {
  const aside = container.querySelector('aside')!;
  expect(aside.getAttribute('data-collapsed')).toBe(String(collapsed));
  expect(aside.style.width).toBe(collapsed ? '40px' : `${width}px`);
  expect(aside.style.getPropertyValue('--resizable-sidebar-expanded-width')).toBe(`${width}px`);
  expect(container.querySelector('[role="separator"]')!.getAttribute('aria-valuenow')).toBe(String(width));
}

describe('bug e9a0eab: the sidebar works in memory when storage throws', () => {
  it('mounts at the clamped default, expanded, and tracks width and collapse in memory whatever storage throws', async () => {
    await fc.assert(fc.asyncProperty(scenarioArb, async ({ actions, defaultWidth, edge, faults, minWidth, span }) => {
      installStorage(faults);
      const maxWidth = minWidth + span;
      const container = document.createElement('div');
      document.body.append(container);
      const root = createRoot(container);
      try {
        await act(async () => root.render(
          <ResizableSidebar defaultWidth={defaultWidth} label='Layers' maxWidth={maxWidth} minWidth={minWidth} resizeEdge={edge} storageKey='property'>
            content
          </ResizableSidebar>
        ));
        const handle = container.querySelector<HTMLElement>('[role="separator"]')!;
        const toggle = container.querySelector<HTMLButtonElement>('.resizable-sidebar-toggle')!;
        let width = clamp(defaultWidth, minWidth, maxWidth);
        let collapsed = false;
        expectSidebar(container, width, collapsed);

        for (const action of actions) {
          if (action.type === 'toggle') {
            await act(async () => toggle.click());
            collapsed = !collapsed;
          } else {
            await act(async () => {
              handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: action.key, shiftKey: action.shift }));
            });
            if (!collapsed) width = widthAfterKey(width, action, edge, minWidth, maxWidth);
          }
          expectSidebar(container, width, collapsed);
        }
      } finally {
        await act(async () => root.unmount());
        container.remove();
        vi.restoreAllMocks();
      }
    }), { numRuns: 25 });
  });
});
