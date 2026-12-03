// @vitest-environment happy-dom

import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fc } from '@/lib/__tests__/property';

const storage = vi.hoisted(() => ({
  loadAutosavedDesign: vi.fn(),
  saveAutosavedDesign: vi.fn(),
  writeAutosaveRecovery: vi.fn(),
}));

vi.mock('@/lib/savedDesigns', () => storage);

import {
  useCanvasDocumentAutosave,
  type CanvasDocumentAutosaveState,
} from '@/hooks/useCanvasDocumentAutosave';

type Snapshot = { revision: string; source: string };

type HarnessProps = {
  applySource: (source: string) => Promise<void> | void;
  delayMs: number;
  enabled?: boolean;
  revision: string;
  source: string | null;
  workspaceKey: string;
};

let latestState: CanvasDocumentAutosaveState | null = null;
let runId = 0;
let visibility: DocumentVisibilityState = 'visible';

function AutosaveHarness(props: HarnessProps) {
  const state = useCanvasDocumentAutosave(props);
  useLayoutEffect(() => { latestState = state; });
  return null;
}

function draftOf(snapshot: Snapshot) {
  return {
    createdAt: '2026-09-01T00:00:00.000Z',
    id: 'autosaved-draft',
    name: 'Autosaved draft',
    origin: 'saved',
    revision: snapshot.revision,
    source: snapshot.source,
    updatedAt: '2026-09-01T00:00:00.000Z',
  };
}

async function microtasks() {
  for (let index = 0; index < 12; index += 1) await Promise.resolve();
}

/** Run an action, then let promise chains and the effects they schedule settle. */
async function settle(action: () => void = () => undefined) {
  await act(async () => {
    action();
    await microtasks();
  });
  for (let round = 0; round < 3; round += 1) await act(microtasks);
}

function nextWorkspaceKey() {
  runId += 1;
  return `glyphfield-saved-designs-v1:property:${runId}`;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  storage.loadAutosavedDesign.mockReset();
  storage.saveAutosavedDesign.mockReset();
  storage.writeAutosaveRecovery.mockReset().mockReturnValue(true);
  latestState = null;
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
});

afterEach(() => {
  Reflect.deleteProperty(document, 'visibilityState');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mountRoot(): { container: HTMLDivElement; root: Root } {
  const container = document.createElement('div');
  document.body.append(container);
  return { container, root: createRoot(container) };
}

async function unmountRoot({ container, root }: { container: HTMLDivElement; root: Root }) {
  await settle(() => root.unmount());
  container.remove();
}

const snapshotArb = (tag: string): fc.Arbitrary<Snapshot> => fc.record({
  revision: fc.string({ maxLength: 4 }).map((value) => `${tag}-r${value}`),
  source: fc.string({ maxLength: 6 }).map((value) => JSON.stringify({ tag, value })),
});

type DisabledStep =
  | { revision: string; source: string | null; type: 'edit' }
  | { milliseconds: number; type: 'advance' }
  | { type: 'pagehide' | 'hidden' | 'visible' };

const disabledStepArb: fc.Arbitrary<DisabledStep> = fc.oneof(
  fc.record({
    revision: fc.string({ maxLength: 4 }),
    source: fc.option(fc.string({ maxLength: 6 }), { nil: null }),
    type: fc.constant('edit' as const),
  }),
  fc.record({ milliseconds: fc.integer({ max: 2_000, min: 0 }), type: fc.constant('advance' as const) }),
  fc.record({ type: fc.constantFrom('pagehide', 'hidden', 'visible') }),
);

describe('bug 3fe722c-b: a disabled autosave never touches storage', () => {
  it('never loads, applies or writes while disabled, and hydrates once when enabled', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(disabledStepArb, { maxLength: 10 }),
      fc.option(snapshotArb('stored'), { nil: null }),
      fc.integer({ max: 400, min: 1 }),
      async (steps, stored, delayMs) => {
        const workspaceKey = nextWorkspaceKey();
        storage.loadAutosavedDesign.mockReset().mockImplementation(async () => stored ? draftOf(stored) : null);
        storage.saveAutosavedDesign.mockReset().mockResolvedValue(undefined);
        storage.writeAutosaveRecovery.mockClear();
        const applySource = vi.fn();
        const host = mountRoot();
        let props: HarnessProps = { applySource, delayMs, enabled: false, revision: 'initial', source: '{"initial":true}', workspaceKey };
        const render = () => settle(() => host.root.render(<AutosaveHarness {...props} />));
        const expectUntouched = () => {
          expect(latestState).toBe('saved');
          expect(storage.loadAutosavedDesign).not.toHaveBeenCalled();
          expect(storage.saveAutosavedDesign).not.toHaveBeenCalled();
          expect(storage.writeAutosaveRecovery).not.toHaveBeenCalled();
          expect(applySource).not.toHaveBeenCalled();
        };
        try {
          await render();
          expectUntouched();
          for (const step of steps) {
            if (step.type === 'edit') {
              props = { ...props, revision: step.revision, source: step.source };
              await render();
            } else if (step.type === 'advance') {
              await settle(() => vi.advanceTimersByTime(step.milliseconds));
            } else if (step.type === 'pagehide') {
              await settle(() => window.dispatchEvent(new Event('pagehide')));
            } else {
              visibility = step.type;
              await settle(() => document.dispatchEvent(new Event('visibilitychange')));
            }
            expectUntouched();
          }
          props = { ...props, enabled: true };
          await render();
          await render();
          expect(storage.loadAutosavedDesign).toHaveBeenCalledExactlyOnceWith(workspaceKey);
          if (stored) expect(applySource).toHaveBeenCalledExactlyOnceWith(stored.source);
          else expect(applySource).not.toHaveBeenCalled();
        } finally {
          await unmountRoot(host);
        }
      },
    ), { numRuns: 25 });
  });
});

describe('bug 7f99591-a: a reopened workspace hydrates only after the previous editor’s pending save', () => {
  it('loads the newest snapshot that the unmounted editor flushed', async () => {
    const editArb = fc.record({
      advance: fc.integer({ max: 400, min: 0 }),
      release: fc.boolean(),
      snapshot: fc.record({ source: fc.string({ maxLength: 6 }) }),
    });
    await fc.assert(fc.asyncProperty(
      fc.option(snapshotArb('stored'), { nil: null }),
      fc.array(editArb, { maxLength: 5 }),
      snapshotArb('reopened'),
      fc.integer({ max: 300, min: 1 }),
      async (stored, edits, reopened, delayMs) => {
        const workspaceKey = nextWorkspaceKey();
        const database = new Map<string, Snapshot>();
        if (stored) database.set(workspaceKey, stored);
        const pendingSaves: Array<() => void> = [];
        const loads: Array<Snapshot | undefined> = [];
        storage.saveAutosavedDesign.mockReset().mockImplementation((key: string, source: string, revision: string) => (
          new Promise<void>((resolve) => {
            pendingSaves.push(() => {
              database.set(key, { revision, source });
              resolve();
            });
          })
        ));
        storage.loadAutosavedDesign.mockReset().mockImplementation(async (key: string) => {
          const value = database.get(key);
          loads.push(value && { ...value });
          return value ? draftOf(value) : null;
        });
        const releaseOne = () => settle(() => pendingSaves.shift()?.());

        const first = mountRoot();
        const applyFirst = vi.fn();
        const render = (root: Root, props: HarnessProps) => settle(() => root.render(<AutosaveHarness {...props} />));
        const base = { applySource: applyFirst, delayMs, workspaceKey };
        await render(first.root, { ...base, revision: 'edit-0', source: '{"edit":0}' });
        for (const [index, edit] of edits.entries()) {
          await render(first.root, { ...base, revision: `edit-${index + 1}`, source: JSON.stringify({ edit: index + 1, value: edit.snapshot.source }) });
          await settle(() => vi.advanceTimersByTime(edit.advance));
          if (edit.release) while (pendingSaves.length) await releaseOne();
        }
        // The newest snapshot is never saved before the editor closes.
        const last: Snapshot = { revision: 'edit-last', source: '{"edit":"last"}' };
        await render(first.root, { ...base, ...last });
        await unmountRoot(first);
        const loadsBeforeReopen = loads.length;

        const second = mountRoot();
        const applySecond = vi.fn();
        try {
          await render(second.root, { applySource: applySecond, delayMs, workspaceKey, ...reopened });
          while (pendingSaves.length) await releaseOne();
          await settle();
          const reopenLoads = loads.slice(loadsBeforeReopen);
          expect(reopenLoads).toEqual([last]);
          expect(applySecond).toHaveBeenCalledExactlyOnceWith(last.source);
        } finally {
          await unmountRoot(second);
          while (pendingSaves.length) await releaseOne();
        }
      },
    ), { numRuns: 25 });
  });
});

type FailureWindowStep = { milliseconds: number; type: 'advance' } | { snapshot: Snapshot; type: 'edit' };

describe('bug 7f99591-b: a failed autosave read never lets the default canvas overwrite storage', () => {
  it('stays in error, writes nothing and retries the read after exactly 1 s until a read succeeds', async () => {
    const windowArb: fc.Arbitrary<FailureWindowStep[]> = fc.array(fc.oneof(
      fc.record({ milliseconds: fc.integer({ max: 999, min: 0 }), type: fc.constant('advance' as const) }),
      fc.record({ snapshot: snapshotArb('edit'), type: fc.constant('edit' as const) }),
    ), { maxLength: 5 });
    await fc.assert(fc.asyncProperty(
      fc.array(windowArb, { maxLength: 3, minLength: 1 }),
      fc.option(snapshotArb('stored'), { nil: null }),
      snapshotArb('initial'),
      fc.integer({ max: 400, min: 1 }),
      async (failureWindows, stored, initial, delayMs) => {
        const workspaceKey = nextWorkspaceKey();
        let readSucceeded = false;
        let loadCount = 0;
        const savesBeforeRead: string[] = [];
        storage.loadAutosavedDesign.mockReset().mockImplementation(async () => {
          loadCount += 1;
          if (loadCount <= failureWindows.length) throw new Error('IndexedDB is temporarily unavailable');
          readSucceeded = true;
          return stored ? draftOf(stored) : null;
        });
        storage.saveAutosavedDesign.mockReset().mockImplementation(async (_key: string, source: string) => {
          if (!readSucceeded) savesBeforeRead.push(source);
        });
        const applySource = vi.fn();
        const host = mountRoot();
        let props: HarnessProps = { applySource, delayMs, workspaceKey, ...initial };
        try {
          await settle(() => host.root.render(<AutosaveHarness {...props} />));
          for (const [index, steps] of failureWindows.entries()) {
            expect(loadCount).toBe(index + 1);
            expect(latestState).toBe('error');
            let elapsed = 0;
            for (const step of steps) {
              if (step.type === 'edit') {
                props = { ...props, ...step.snapshot };
                await settle(() => host.root.render(<AutosaveHarness {...props} />));
              } else {
                const milliseconds = Math.min(step.milliseconds, 999 - elapsed);
                elapsed += milliseconds;
                await settle(() => vi.advanceTimersByTime(milliseconds));
              }
              expect(loadCount).toBe(index + 1);
              expect(latestState).toBe('error');
              expect(savesBeforeRead).toEqual([]);
            }
            await settle(() => vi.advanceTimersByTime(1_000 - elapsed));
            expect(loadCount).toBe(index + 2);
          }
          expect(readSucceeded).toBe(true);
          if (stored) expect(applySource).toHaveBeenCalledExactlyOnceWith(stored.source);
          await settle(() => vi.advanceTimersByTime(delayMs));
          expect(savesBeforeRead).toEqual([]);
          expect(latestState === 'saved' || latestState === 'saving').toBe(true);
        } finally {
          await unmountRoot(host);
        }
      },
    ), { numRuns: 25 });
  });
});

type SaveStep =
  | { index: number; type: 'edit' }
  | { type: 'undo' }
  | { type: 'drain' }
  | { milliseconds: number; type: 'advance' }
  | { type: 'resolve' }
  | { type: 'reject' };

const timingStepArb: fc.Arbitrary<SaveStep> = fc.oneof(
  { arbitrary: fc.integer({ max: 600, min: 0 }).map((milliseconds) => ({ milliseconds, type: 'advance' as const })), weight: 3 },
  { arbitrary: fc.constantFrom<SaveStep>({ type: 'resolve' }, { type: 'reject' }), weight: 2 },
);

/** Each edit is a snapshot never seen before, so no write can already hold it. */
const editStepArb: fc.Arbitrary<SaveStep> = fc.oneof(
  { arbitrary: fc.integer({ max: 1_000, min: 0 }).map((index) => ({ index, type: 'edit' as const })), weight: 3 },
  { arbitrary: timingStepArb, weight: 5 },
);

/**
 * Any history of new edits, then every write lands, then an edit is undone
 * while its write is still in flight.
 */
const undoDuringWriteArb: fc.Arbitrary<SaveStep[]> = fc.tuple(fc.array(editStepArb, { maxLength: 8 }), fc.integer({ max: 1_000, min: 0 }))
  .map(([prefix, index]) => [
    ...prefix,
    { type: 'drain' },
    { index, type: 'edit' },
    { milliseconds: 600, type: 'advance' },
    { type: 'undo' },
    { type: 'resolve' },
  ]);

type PendingWrite = { reject: () => void; resolve: () => void };

/** One editor session: its snapshot history and the writes the hook has started. */
class SaveSession {
  readonly history: Snapshot[];
  readonly pending: PendingWrite[] = [];
  lastWritten: Snapshot | null;
  private edits = 0;

  constructor(stored: Snapshot | null, private readonly render: (snapshot: Snapshot) => Promise<void>) {
    this.history = [stored ?? { revision: 'initial', source: '{"initial":true}' }];
    this.lastWritten = stored;
  }

  current(): Snapshot {
    return this.history.at(-1)!;
  }

  async apply(step: SaveStep) {
    if (step.type === 'edit') {
      this.edits += 1;
      this.history.push({ revision: `edit-${this.edits}`, source: JSON.stringify({ edit: this.edits, value: step.index }) });
      await this.render(this.current());
    } else if (step.type === 'undo') {
      if (this.history.length < 2) return;
      this.history.pop();
      await this.render(this.current());
    } else if (step.type === 'advance') {
      await settle(() => vi.advanceTimersByTime(step.milliseconds));
    } else if (step.type === 'drain') {
      // Let every debounce and retry fire and every write land.
      for (let round = 0; round < 6; round += 1) {
        await settle(() => vi.advanceTimersByTime(2_000));
        await this.resolveAll();
      }
    } else {
      const write = this.pending.shift();
      if (write) await settle(() => write[step.type]());
    }
  }

  async resolveAll() {
    while (this.pending.length) await settle(() => this.pending.shift()?.resolve());
  }

  unsaved(): boolean {
    const current = this.current();
    return this.lastWritten === null
      || this.lastWritten.revision !== current.revision
      || this.lastWritten.source !== current.source;
  }
}

/** Drive edits, debounce time and write outcomes; status must never claim an unwritten snapshot. */
async function expectUnsavedEditsReportSaving(stored: Snapshot | null, steps: readonly SaveStep[], delayMs: number) {
  const workspaceKey = nextWorkspaceKey();
  const host = mountRoot();
  const session = new SaveSession(stored, (snapshot) => settle(() => host.root.render(
    <AutosaveHarness applySource={() => undefined} delayMs={delayMs} workspaceKey={workspaceKey} {...snapshot} />,
  )));
  storage.loadAutosavedDesign.mockReset().mockResolvedValue(stored ? draftOf(stored) : null);
  storage.saveAutosavedDesign.mockReset().mockImplementation((_key: string, source: string, revision: string) => (
    new Promise<void>((resolve, reject) => {
      session.pending.push({
        reject: () => reject(new Error('quota')),
        resolve: () => {
          session.lastWritten = { revision, source };
          resolve();
        },
      });
    })
  ));
  try {
    await settle(() => host.root.render(
      <AutosaveHarness applySource={() => undefined} delayMs={delayMs} workspaceKey={workspaceKey} {...session.current()} />,
    ));
    for (const step of steps) {
      await session.apply(step);
      if (session.unsaved()) expect(['saving', 'error']).toContain(latestState);
    }
  } finally {
    await unmountRoot(host);
    await session.resolveAll();
  }
}

describe('bug 7f99591-c: an unsaved edit is never reported as saved', () => {
  it('reports saving (or a standing error) whenever the current snapshot differs from the last written one', async () => {
    await fc.assert(fc.asyncProperty(
      fc.option(snapshotArb('stored'), { nil: null }),
      fc.array(editStepArb, { maxLength: 14 }),
      fc.integer({ max: 300, min: 1 }),
      expectUnsavedEditsReportSaving,
    ), { numRuns: 25 });
  });

  // Bug on main: hydrate A, edit to B, let the debounce start write(B), undo to A, then write(B) lands:
  // storage holds B, the canvas shows A, status stays 'saved' and no write of A is scheduled.
  it.fails('also holds when an edit is undone while its write is in flight', async () => {
    await fc.assert(fc.asyncProperty(
      fc.option(snapshotArb('stored'), { nil: null }),
      undoDuringWriteArb,
      fc.integer({ max: 300, min: 1 }),
      expectUnsavedEditsReportSaving,
    ), { numRuns: 10 });
  });
});
