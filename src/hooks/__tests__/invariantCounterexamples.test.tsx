// @vitest-environment happy-dom

import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  loadAutosavedDesign: vi.fn(),
  saveAutosavedDesign: vi.fn(),
  writeAutosaveRecovery: vi.fn(),
}));

vi.mock('@/lib/savedDesigns', () => storage);

import { useExpressionDocument } from '@/components/expressions/useExpressionDocument';
import {
  useCanvasDocumentAutosave,
  type CanvasDocumentAutosaveState,
} from '@/hooks/useCanvasDocumentAutosave';
import { readPersistentValue, schedulePersistentWrite } from '@/hooks/usePersistentState';
import { BUILT_IN_BRAND_IDENTITIES } from '@/lib/brandIdentity';
import { patchElement, slotElement } from '@/lib/expressionModel';
import { withExpressionMirrors } from '@/lib/expressionSource';
import { createExpressionDocument } from '@/lib/expressionTemplates';

// Each test asserts the correct behavior on the shrunk counterexample from
// invariants/INVARIANTS.md, so it fails today. `it.fails` turns that failure
// into a pass; the day a bug is fixed, its test fails and should become `it`.

type AutosaveProps = {
  applySource: (source: string) => Promise<void> | void;
  onState: (state: CanvasDocumentAutosaveState) => void;
  revision: string;
  source: string | null;
  workspaceKey: string;
};

function AutosaveHarness({ applySource, onState, revision, source, workspaceKey }: AutosaveProps) {
  const state = useCanvasDocumentAutosave({ applySource, delayMs: 180, revision, source, workspaceKey });
  useEffect(() => {
    onState(state);
  }, [onState, state]);
  return null;
}

type ExpressionHandle = ReturnType<typeof useExpressionDocument>;

function ExpressionHarness({ initial, onHandle }: {
  initial: () => ReturnType<typeof createExpressionDocument>;
  onHandle: (handle: ExpressionHandle) => void;
}) {
  onHandle(useExpressionDocument(initial));
  return null;
}

async function settle() {
  for (let index = 0; index < 6; index += 1) await Promise.resolve();
}

describe('open counterexamples (invariants/INVARIANTS.md)', () => {
  let container: HTMLDivElement;
  let root: Root;
  let states: CanvasDocumentAutosaveState[];
  // The simulated store holds the last write that completed.
  let stored: { revision: string; source: string } | null;
  let pendingWrites: Array<() => void>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    stored = null;
    pendingWrites = [];
    storage.loadAutosavedDesign.mockReset().mockImplementation(async () => (stored ? { ...stored } : null));
    storage.saveAutosavedDesign.mockReset().mockImplementation((_key: string, source: string, revision: string) => (
      new Promise<void>((resolve) => {
        pendingWrites.push(() => {
          stored = { revision, source };
          resolve();
        });
      })
    ));
    storage.writeAutosaveRecovery.mockReset().mockReturnValue(true);
    states = [];
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
      await settle();
    });
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
    document.body.replaceChildren();
  });

  async function renderAutosave(props: Omit<AutosaveProps, 'onState'>) {
    await act(async () => {
      root.render(<AutosaveHarness {...props} onState={(state) => states.push(state)} />);
      await settle();
    });
  }

  async function tick(ms: number) {
    await act(async () => {
      vi.advanceTimersByTime(ms);
      await settle();
    });
  }

  async function completeWrites() {
    await act(async () => {
      while (pendingWrites.length) {
        pendingWrites.shift()!();
        await settle();
      }
      await settle();
    });
  }

  // A crash, or the project open in another tab, shows the edit the user undid.
  it.fails('HI-01: when autosave reports saved, storage holds the current state', async () => {
    const applySource = vi.fn();
    stored = { revision: 'r0', source: 'S0' };
    await renderAutosave({ applySource, revision: 'r0', source: 'S0', workspaceKey: 'hi-01' });
    // Edit to S1; the debounced write starts and stays in flight.
    await renderAutosave({ applySource, revision: 'r1', source: 'S1', workspaceKey: 'hi-01' });
    await tick(200);
    // Undo back to S0 while S1 is still being written.
    await renderAutosave({ applySource, revision: 'r0', source: 'S0', workspaceKey: 'hi-01' });
    for (let round = 0; round < 3; round += 1) {
      await tick(1_000);
      await completeWrites();
    }
    expect([states.at(-1), stored?.source]).toEqual(['saved', 'S0']);
  });

  // A stored draft the current parser rejects is retried every second and blocks every
  // save and the pagehide flush: every edit in that session is lost.
  it.fails('HI-02: a draft that fails to apply does not stop autosave', async () => {
    stored = { revision: 'rb', source: 'BAD' };
    const applySource = vi.fn((source: string) => {
      if (source === 'BAD') throw new Error('cannot parse');
    });
    await renderAutosave({ applySource, revision: 'r-default', source: 'DEFAULT', workspaceKey: 'hi-02' });
    await renderAutosave({ applySource, revision: 'r-edit', source: 'USER-EDIT', workspaceKey: 'hi-02' });
    for (let second = 0; second < 10; second += 1) {
      await tick(1_000);
      await completeWrites();
    }
    expect(stored?.source).toBe('USER-EDIT');
  });

  // With localStorage full (large recovery copies can fill it), a failed write makes the
  // editor read back the older value.
  it.fails('HI-03: a failed persistent write keeps the newest value readable', () => {
    window.localStorage.setItem('hi-03', JSON.stringify('old'));
    schedulePersistentWrite('hi-03', 'new');
    const setItem = window.localStorage.setItem.bind(window.localStorage);
    vi.spyOn(window.localStorage, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === 'hi-03') throw new DOMException('quota', 'QuotaExceededError');
      setItem(key, value);
    });
    window.dispatchEvent(new Event('pagehide'));
    expect(readPersistentValue('hi-03', 'fallback')).toBe('new');
  });

  // Undo restores the old revision, so after edit, checkpoint, undo and a different edit
  // the version controls show "Checkpoint Saved" with Save disabled, and "New Blank Design"
  // skips saving: the edit is never checkpointed.
  it.fails('HI-04: an expression checkpoint revision matches only the same content', async () => {
    const identity = BUILT_IN_BRAND_IDENTITIES.find(({ id }) => id === 'gt')!;
    const initial = createExpressionDocument('blog', identity);
    const headlineId = slotElement(initial, initial.pageIds[0]!, 'headline')!.id;
    let handle: ExpressionHandle | undefined;
    await act(async () => {
      root.render(<ExpressionHarness initial={() => initial} onHandle={(next) => { handle = next; }} />);
      await settle();
    });
    await act(async () => { handle!.commit((document) => patchElement(document, headlineId, { content: 'Checkpointed headline' })); });
    const checkpoint = withExpressionMirrors(handle!.document).revision;
    await act(async () => { handle!.undo(); });
    await act(async () => { handle!.commit((document) => patchElement(document, headlineId, { content: 'Different headline' })); });
    expect(withExpressionMirrors(handle!.document).revision).not.toBe(checkpoint);
  });
});
