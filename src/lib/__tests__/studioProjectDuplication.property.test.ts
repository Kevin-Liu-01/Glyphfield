// @vitest-environment happy-dom
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { capturePersistentValues, schedulePersistentWrite } from '@/hooks/usePersistentState';
import type { BrandIdentity } from '../brandIdentity';
import {
  autosaveRecoveryStorageKey,
  createAutosavedDesign,
  loadProjectDesignRecords,
  saveAutosavedDesign,
  saveSavedDesign,
  savedDesignRecordKey,
  savedDesignStorageKey,
  type SavedDesign,
  type SavedDesignRecord,
} from '../savedDesigns';
import { duplicateStudioProject } from '../studioProjectDuplication';
import { registerStudioProjectSnapshot } from '../studioProjectSnapshots';
import { builtInIdentityArb } from './arbitraries/brandIdentity';
import { fc } from './property';

const PROJECT = 'original';
// Shares a prefix with the project id but is a different project.
const OTHER = 'original-other';
const TOOLS = ['logo-shader', 'animation', 'material'] as const;
const DRAFT_PREFIXES = ['glyphfield-draft-v1', 'glyphfield-active-saved-design-v1'] as const;

type Snapshot = { revision: string; source: string };
type Timed = Snapshot & { updatedAt: string };

const isoArb = fc.integer({ max: 1_800_000_000_000, min: 1_700_000_000_000 }).map((time) => new Date(time).toISOString());
const sourceArb = fc.string({ maxLength: 8 }).map((value) => JSON.stringify({ canvas: value }));
const timedArb: fc.Arbitrary<Timed> = fc.record({ revision: fc.string({ maxLength: 4 }), source: sourceArb, updatedAt: isoArb });

function namedArb(ids: readonly string[]): fc.Arbitrary<SavedDesign[]> {
  return fc.uniqueArray(fc.record({
    createdAt: isoArb,
    id: fc.constantFrom(...ids),
    name: fc.string({ maxLength: 6 }),
    origin: fc.constantFrom('clone' as const, 'fork' as const, 'saved' as const),
    source: sourceArb,
    updatedAt: isoArb,
  }), { maxLength: 3, selector: (design) => design.id });
}

type ToolWork = {
  autosave: Timed | null;
  legacy: SavedDesign[] | null;
  live: Snapshot | null;
  named: SavedDesign[];
  recovery: Timed | null;
};

const toolWorkArb: fc.Arbitrary<ToolWork> = fc.record({
  autosave: fc.option(timedArb, { nil: null }),
  legacy: fc.option(namedArb(['v1', 'v2', 'legacy']), { nil: null }),
  live: fc.option(fc.record({ revision: fc.string({ maxLength: 4 }), source: sourceArb }), { nil: null }),
  named: namedArb(['v1', 'v2', 'v3']),
  recovery: fc.option(timedArb, { nil: null }),
});

type Draft = { field: string; owner: string; pending: boolean; prefix: (typeof DRAFT_PREFIXES)[number]; tool: string; value: unknown };

const draftArb: fc.Arbitrary<Draft> = fc.record({
  field: fc.constantFrom('settings', 'zoom', 'layout'),
  owner: fc.constantFrom(PROJECT, OTHER),
  pending: fc.boolean(),
  prefix: fc.constantFrom(...DRAFT_PREFIXES),
  tool: fc.constantFrom(...TOOLS),
  value: fc.jsonValue({ maxDepth: 1 }),
});

function draftKey({ field, owner, prefix, tool }: Draft): string {
  return prefix === 'glyphfield-draft-v1' ? `${prefix}:${owner}:${tool}:${field}` : `${prefix}:${owner}:${tool}`;
}

function workspace(identityId: string, tool: string) {
  return savedDesignStorageKey(identityId, tool);
}

/** Records keyed by their path below the project's workspace prefix, so two projects compare directly. */
function relativeRecords(identityId: string, records: readonly SavedDesignRecord[]) {
  const prefix = savedDesignStorageKey(identityId, '');
  return Object.fromEntries(records.map((record) => {
    expect(record.key).toBe(savedDesignRecordKey(record.workspaceKey, record.design.id));
    expect(record.workspaceKey.startsWith(prefix)).toBe(true);
    return [record.key.slice(prefix.length), record.design];
  }));
}

function withoutTimes(design: SavedDesign) {
  const { createdAt: _createdAt, updatedAt: _updatedAt, ...rest } = design;
  return rest;
}

/** Every stored or queued value, the view a reload would see. */
function logicalStorage(): Map<string, string> {
  return capturePersistentValues(['']);
}

const cleanups: Array<() => void> = [];

type Failure = 'none' | 'snapshot' | 'write';

/** Store a project's work the way closed and open editors leave it. */
async function seedProject(work: readonly ToolWork[], drafts: readonly Draft[], otherAutosave: Timed | null, failure: Failure) {
  // Seed IndexedDB first: saving an autosave clears a matching recovery copy.
  for (const [index, tool] of TOOLS.entries()) {
    const { autosave, named } = work[index]!;
    if (autosave) await saveAutosavedDesign(workspace(PROJECT, tool), autosave.source, autosave.revision, autosave.updatedAt);
    for (const design of named) await saveSavedDesign(workspace(PROJECT, tool), design);
  }
  if (otherAutosave) await saveAutosavedDesign(workspace(OTHER, 'material'), otherAutosave.source, otherAutosave.revision, otherAutosave.updatedAt);
  localStorage.setItem('glyphfield-theme-v1', '"dark"');
  TOOLS.forEach((tool, index) => seedOpenEditor(tool, work[index]!, failure === 'snapshot' && index === 0));
  for (const draft of drafts) {
    if (draft.pending) schedulePersistentWrite(draftKey(draft), draft.value);
    else localStorage.setItem(draftKey(draft), JSON.stringify(draft.value));
  }
}

/** Legacy versions, an unload recovery copy and a live editor snapshot for one tool. */
function seedOpenEditor(tool: string, { legacy, live, recovery }: ToolWork, snapshotFails: boolean) {
  const key = workspace(PROJECT, tool);
  if (legacy) localStorage.setItem(key, JSON.stringify(legacy));
  if (recovery) localStorage.setItem(autosaveRecoveryStorageKey(key), JSON.stringify(createAutosavedDesign({ now: recovery.updatedAt, ...recovery })));
  if (!live) return;
  const read = snapshotFails ? async () => { throw new Error('Assets still loading'); } : async () => live;
  cleanups.push(registerStudioProjectSnapshot(key, read));
}

/** The newest stored design per record path, and the live snapshots that replace autosaves. */
function expectedCopy(work: readonly ToolWork[]) {
  const stored = new Map<string, SavedDesign>();
  const live = new Map<string, Snapshot>();
  const merge = (path: string, design: SavedDesign) => {
    const current = stored.get(path);
    if (!current || design.updatedAt > current.updatedAt) stored.set(path, design);
  };
  for (const [index, tool] of TOOLS.entries()) {
    const toolWork = work[index]!;
    for (const design of [...toolWork.named, ...toolWork.legacy ?? []]) merge(`${tool}:${design.id}`, design);
    const draftPath = `${tool}:autosave:autosaved-draft`;
    for (const timed of [toolWork.autosave, toolWork.recovery]) {
      if (timed) merge(draftPath, createAutosavedDesign({ now: timed.updatedAt, ...timed }));
    }
    if (toolWork.live) live.set(draftPath, toolWork.live);
  }
  return { live, stored };
}

/** Make the copy's IndexedDB write fail: the copy opens the database once to read, then once to write. */
function failSecondOpen() {
  const nativeOpen = indexedDB.open.bind(indexedDB);
  let opens = 0;
  return vi.spyOn(indexedDB, 'open').mockImplementation((...args) => {
    opens += 1;
    if (opens === 2) throw new Error('Storage full');
    return nativeOpen(...args);
  });
}

async function expectCompleteCopy(copy: BrandIdentity, original: BrandIdentity, work: readonly ToolWork[], before: Map<string, string>) {
  expect(copy.id).not.toBe(PROJECT);
  expect(copy.assets).toEqual(original.assets);
  const { live, stored } = expectedCopy(work);
  const copied = relativeRecords(copy.id, await loadProjectDesignRecords(copy.id));
  expect(Object.keys(copied).sort()).toEqual([...new Set([...stored.keys(), ...live.keys()])].sort());
  for (const [path, design] of stored) if (!live.has(path)) expect(copied[path]).toEqual(design);
  for (const [path, snapshot] of live) {
    expect(withoutTimes(copied[path]!)).toEqual(withoutTimes(createAutosavedDesign({ now: '', ...snapshot })));
  }
  // Only this project's drafts are copied, value for value; everything else is unchanged.
  const projectDrafts = [...before].filter(([key]) => DRAFT_PREFIXES.some((prefix) => key.startsWith(`${prefix}:${PROJECT}:`)));
  const after = logicalStorage();
  const isCopy = (key: string) => key.includes(`:${copy.id}:`);
  expect(new Map([...after].filter(([key]) => isCopy(key))))
    .toEqual(new Map(projectDrafts.map(([key, value]) => [key.replace(`:${PROJECT}:`, `:${copy.id}:`), value])));
  expect(new Map([...after].filter(([key]) => !isCopy(key)))).toEqual(before);
}

beforeEach(() => {
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  localStorage.clear();
});

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  window.dispatchEvent(new Event('pagehide'));
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('bug 0202b5a-a: duplicating a project copies all of its work and nothing else', () => {
  it('re-keys every newest record, live snapshot and project draft under the copy, leaving the original unchanged', async () => {
    await fc.assert(fc.asyncProperty(
      builtInIdentityArb,
      fc.array(toolWorkArb, { maxLength: TOOLS.length, minLength: TOOLS.length }),
      fc.array(draftArb, { maxLength: 6 }),
      fc.option(timedArb, { nil: null }),
      fc.constantFrom<Failure>('none', 'none', 'snapshot', 'write'),
      async (base, work, drafts, otherAutosave, failure) => {
        vi.stubGlobal('indexedDB', new IDBFactory());
        localStorage.clear();
        const identity = { ...base, id: PROJECT };
        const original = structuredClone(identity);
        try {
          await seedProject(work, drafts, otherAutosave, failure);
          const { live, stored } = expectedCopy(work);
          const before = logicalStorage();
          const originalRecords = await loadProjectDesignRecords(PROJECT);
          const otherRecords = await loadProjectDesignRecords(OTHER);
          const failsSnapshot = failure === 'snapshot' && work[0]!.live !== null;
          // With nothing to copy the write is skipped, so it cannot fail.
          const failsWrite = failure === 'write' && stored.size + live.size > 0;
          const openSpy = failure === 'write' ? failSecondOpen() : null;

          const copying = duplicateStudioProject(identity, [identity.name]);
          if (failsSnapshot || failsWrite) {
            await expect(copying).rejects.toThrow(failsSnapshot ? 'Assets still loading' : 'Storage full');
            openSpy?.mockRestore();
            // No copied key remains.
            expect(logicalStorage()).toEqual(before);
          } else {
            const copy = await copying;
            openSpy?.mockRestore();
            await expectCompleteCopy(copy, original, work, before);
          }
          // The original project and its neighbour are untouched either way.
          expect(identity).toEqual(original);
          expect(await loadProjectDesignRecords(PROJECT)).toEqual(originalRecords);
          expect(await loadProjectDesignRecords(OTHER)).toEqual(otherRecords);
        } finally {
          cleanups.splice(0).forEach((cleanup) => cleanup());
          // Land queued drafts now so they cannot reach the next run's storage.
          window.dispatchEvent(new Event('pagehide'));
          localStorage.clear();
        }
      },
    ), { numRuns: 25 });
  });
});
