import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  loadAutosavedDesign,
  loadSavedDesigns,
  renameSavedDesign,
  saveAutosavedDesign,
  saveProjectDesignRecords,
  saveSavedDesign,
  savedDesignRecordKey,
  savedDesignStorageKey,
  type SavedDesign,
} from '@/lib/savedDesigns';
import { fc } from './property';

/** A Storage with a byte quota (counted in UTF-16 code units, as browsers do). */
class QuotaStorage {
  readonly values = new Map<string, string>();
  accept = true;
  constructor(readonly quota = Number.POSITIVE_INFINITY) {}
  getItem(key: string) { return this.values.get(key) ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) {
    let used = key.length + value.length;
    for (const [other, stored] of this.values) if (other !== key) used += other.length + stored.length;
    if (!this.accept || used > this.quota) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    this.values.set(key, value);
  }
}

let localStorage: QuotaStorage;

/** Install a fresh Storage and an IndexedDB (a fresh fake unless one is given, `undefined` included). */
function useStorage(storage: QuotaStorage, ...indexedDB: [unknown?]) {
  localStorage = storage;
  vi.stubGlobal('window', { localStorage });
  vi.stubGlobal('indexedDB', indexedDB.length ? indexedDB[0] : new IDBFactory());
}

beforeEach(() => {
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  useStorage(new QuotaStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const TOOLS = ['material', 'animation', 'lottie'] as const;
const workspaceArb = fc.constantFrom(...TOOLS).map((tool) => savedDesignStorageKey('gt', tool));
const sourceArb = fc.string({ maxLength: 12 }).map((value) => JSON.stringify({ value }));
const revisionArb = fc.string({ maxLength: 6 });
const isoArb = fc.integer({ max: 4_000_000_000_000, min: 1_000_000_000_000 }).map((time) => new Date(time).toISOString());

function designArb(id: fc.Arbitrary<string>): fc.Arbitrary<SavedDesign> {
  return fc.record({
    createdAt: isoArb,
    id,
    name: fc.string({ maxLength: 8 }),
    origin: fc.constantFrom('clone' as const, 'fork' as const, 'saved' as const),
    parentId: fc.option(fc.constantFrom('original', 'v1'), { nil: undefined }),
    revision: fc.option(revisionArb, { nil: undefined }),
    source: sourceArb,
    updatedAt: isoArb,
  }, { requiredKeys: ['createdAt', 'id', 'name', 'origin', 'source', 'updatedAt'] });
}

const namedIdArb = fc.constantFrom('v1', 'v2', 'v3', 'launch', 'fork-1');

function byId(designs: readonly SavedDesign[]): SavedDesign[] {
  return [...designs].sort((left, right) => left.id.localeCompare(right.id));
}

/** IndexedDB failures: no API, a throwing open, and an open request that errors. */
const brokenIndexedDbArb = fc.constantFrom('missing', 'throws', 'errors').map((mode) => {
  if (mode === 'missing') return undefined;
  return {
    open() {
      if (mode === 'throws') throw new DOMException('The operation is insecure.', 'SecurityError');
      const request = new EventTarget() as EventTarget & { error: DOMException };
      request.error = new DOMException('Disk full', 'UnknownError');
      queueMicrotask(() => request.dispatchEvent(new Event('error')));
      return request;
    },
  };
});

describe('bug 7f99591-e: autosave falls back to the recovery copy when IndexedDB fails', () => {
  it('a save resolves exactly when Storage takes the recovery copy, and a load returns the last one taken', async () => {
    await fc.assert(fc.asyncProperty(
      brokenIndexedDbArb,
      fc.array(fc.record({ accept: fc.boolean(), key: workspaceArb, now: isoArb, revision: revisionArb, source: sourceArb }), { maxLength: 8, minLength: 1 }),
      async (indexedDB, saves) => {
        useStorage(new QuotaStorage(), indexedDB);
        const kept = new Map<string, { revision: string; source: string }>();
        for (const save of saves) {
          localStorage.accept = save.accept;
          const saving = saveAutosavedDesign(save.key, save.source, save.revision, save.now);
          if (save.accept) {
            await expect(saving).resolves.toBeUndefined();
            kept.set(save.key, { revision: save.revision, source: save.source });
          } else {
            await expect(saving).rejects.toThrow();
          }
          localStorage.accept = true;
          for (const key of new Set(saves.map(({ key: workspaceKey }) => workspaceKey))) {
            const expected = kept.get(key);
            if (expected) await expect(loadAutosavedDesign(key)).resolves.toMatchObject({ id: 'autosaved-draft', ...expected });
            else await expect(loadAutosavedDesign(key)).rejects.toThrow();
          }
        }
      },
    ), { numRuns: 25 });
  });
});

describe('bug 7f99591-f: renaming a design changes only its name, never its newer source', () => {
  it('keeps the latest saved source and revision under the new name', async () => {
    await fc.assert(fc.asyncProperty(
      workspaceArb,
      fc.uniqueArray(designArb(namedIdArb), { maxLength: 4, minLength: 1, selector: (design) => design.id }),
      fc.nat(),
      fc.record({ revision: revisionArb, source: sourceArb, updatedAt: isoArb }),
      fc.string({ maxLength: 10 }),
      async (workspaceKey, designs, pick, newer, name) => {
        useStorage(new QuotaStorage());
        for (const design of designs) await saveSavedDesign(workspaceKey, design);
        // The version list loads its copy; the canvas then saves newer source under the same id.
        await loadSavedDesigns(workspaceKey);
        const target = designs[pick % designs.length]!;
        const saved = { ...target, ...newer };
        await saveSavedDesign(workspaceKey, saved);
        await renameSavedDesign(workspaceKey, target.id, name);
        const expected = designs.map((design) => design.id === target.id ? { ...saved, name } : design);
        expect(byId(await loadSavedDesigns(workspaceKey))).toEqual(byId(expected));
      },
    ), { numRuns: 25 });
  });
});

type DraftStep =
  | { key: string; now: string; revision: string; source: string; type: 'autosave' }
  | { design: SavedDesign; key: string; type: 'named' };

describe('bug 8de1f0a-b: the working canvas autosave round-trips and stays out of named versions', () => {
  it('loads the newest autosave per workspace and never lists it as a named design', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(fc.oneof(
        fc.record({ key: workspaceArb, now: isoArb, revision: revisionArb, source: sourceArb, type: fc.constant('autosave' as const) }),
        fc.record({ design: designArb(namedIdArb), key: workspaceArb, type: fc.constant('named' as const) }),
      ), { maxLength: 8, minLength: 1 }),
      async (steps: DraftStep[]) => {
        useStorage(new QuotaStorage());
        const autosaves = new Map<string, { revision: string; source: string }>();
        const named = new Map<string, Map<string, SavedDesign>>();
        for (const step of steps) {
          if (step.type === 'autosave') {
            await saveAutosavedDesign(step.key, step.source, step.revision, step.now);
            autosaves.set(step.key, { revision: step.revision, source: step.source });
          } else {
            await saveSavedDesign(step.key, step.design);
            named.set(step.key, new Map(named.get(step.key)).set(step.design.id, step.design));
          }
        }
        for (const key of TOOLS.map((tool) => savedDesignStorageKey('gt', tool))) {
          const expected = autosaves.get(key);
          const draft = await loadAutosavedDesign(key);
          if (expected) expect(draft).toMatchObject({ id: 'autosaved-draft', name: 'Autosaved draft', ...expected });
          else expect(draft).toBeNull();
          const listed = await loadSavedDesigns(key);
          expect(listed.some(({ id }) => id === 'autosaved-draft')).toBe(false);
          expect(byId(listed)).toEqual(byId([...(named.get(key)?.values() ?? [])]));
        }
      },
    ), { numRuns: 25 });
  });
});

describe('bug 70d3688-b: saved designs live in IndexedDB, migrate from localStorage once, and survive any size', () => {
  it('merges legacy designs into IndexedDB, clears the legacy key, and round-trips large sources', async () => {
    const QUOTA = 64 * 1024;
    await fc.assert(fc.asyncProperty(
      workspaceArb,
      fc.uniqueArray(designArb(namedIdArb), { maxLength: 3, selector: (design) => design.id }),
      fc.uniqueArray(designArb(fc.constantFrom('v1', 'v2', 'legacy-1', 'legacy-2')), { maxLength: 3, selector: (design) => design.id }),
      fc.array(fc.constantFrom<unknown>(null, 7, 'text', { id: 'no-source' }, { source: 'no-id' }), { maxLength: 2 }),
      fc.boolean(),
      fc.integer({ max: 4 * QUOTA, min: 0 }),
      async (workspaceKey, stored, legacy, malformed, legacyPresent, size) => {
        useStorage(new QuotaStorage(QUOTA));
        await saveProjectDesignRecords(stored.map((design) => ({ design, key: savedDesignRecordKey(workspaceKey, design.id), workspaceKey })));
        if (legacyPresent) localStorage.setItem(workspaceKey, JSON.stringify([...legacy, ...malformed]));
        const migrated = legacyPresent ? legacy.filter(({ id }) => !stored.some((design) => design.id === id)) : [];
        const expected = byId([...stored, ...migrated]);

        expect(byId(await loadSavedDesigns(workspaceKey))).toEqual(expected);
        expect(localStorage.getItem(workspaceKey) === null).toBe(!legacyPresent || migrated.length > 0);
        expect(byId(await loadSavedDesigns(workspaceKey))).toEqual(expected);

        const large: SavedDesign = {
          createdAt: '2026-08-27T00:00:00.000Z',
          id: 'large',
          name: 'Image-heavy design',
          origin: 'saved',
          source: JSON.stringify({ image: `data:image/png;base64,${'A'.repeat(size)}` }),
          updatedAt: '2026-08-27T00:00:00.000Z',
        };
        await saveSavedDesign(workspaceKey, large);
        expect(byId(await loadSavedDesigns(workspaceKey))).toEqual(byId([...expected, large]));
        // A neighbouring workspace never sees these designs.
        const neighbour = workspaceKey === savedDesignStorageKey('gt', 'material') ? savedDesignStorageKey('gt', 'animation') : savedDesignStorageKey('gt', 'material');
        expect(await loadSavedDesigns(neighbour)).toEqual([]);
      },
    ), { numRuns: 25 });
  });
});
