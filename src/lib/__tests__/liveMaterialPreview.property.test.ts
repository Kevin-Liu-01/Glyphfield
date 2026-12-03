// @vitest-environment happy-dom

// Row 1775fb3-b (runtime registration) lives in pausedCompositionRedraw.property.test.ts,
// because its redraw clause needs the paused-composition observer.

import { describe, expect, it } from 'vitest';

import {
  clearLiveMaterialTimePreview,
  hasUncommittedShaderPreview,
  holdLiveMaterialPreviews,
  LIVE_MATERIAL_PATTERN_SCALE_PREVIEW_EVENT,
  LIVE_MATERIAL_SETTINGS_PREVIEW_EVENT,
  LIVE_MATERIAL_TIME_PREVIEW_EVENT,
  normalizeLiveMaterialFrameState,
  previewLiveMaterialPatternScale,
  previewLiveMaterialSettings,
  previewLiveMaterialTime,
  type LiveMaterialFrameState,
} from '../liveMaterialPreview';
import { DEFAULT_LIVE_MATERIAL_SETTINGS, type LiveMaterialSettings } from '../liveMaterials';
import { clampShaderZoom } from '../shaderZoom';
import { fc } from './property';

const ENGINES: readonly LiveMaterialFrameState['engine'][] = ['paper', 'webgl', 'canvas2d', 'shadergradient', 'fluid', 'webgpu'];

describe('bug eb50fc0-c: saved anchors are kept for every native engine', () => {
  const numberLike = fc.oneof(
    { arbitrary: fc.double({ max: 1e6, min: -1e6, noNaN: true }), weight: 4 },
    { arbitrary: fc.double(), weight: 2 },
    { arbitrary: fc.constantFrom('12', null, undefined, true), weight: 1 },
  );
  const optionalFields = {
    loopDurationMs: numberLike,
    // Lengths straddle the 160-character limit.
    materialId: fc.oneof(fc.integer({ max: 170, min: 150 }).map((length) => 'm'.repeat(length)), fc.string({ maxLength: 12 }), fc.constant(42)),
    pointer: fc.oneof(fc.record({ x: numberLike, y: numberLike }), fc.constantFrom(null, 'center', 3)),
  };
  const validStateArb = fc.record({
    // WebGL first: fast-check shrinks toward the first value, and Paper was the one engine kept before the fix.
    engine: fc.constantFrom('webgl', ...ENGINES.filter((engine) => engine !== 'webgl')),
    frame: fc.double({ max: 1e9, min: -1e9, noNaN: true }),
    timelineTimeMs: fc.double({ max: 1e7, min: -1e3, noNaN: true }),
    version: fc.constantFrom(1, 2),
    ...optionalFields,
  }, { requiredKeys: ['engine', 'frame', 'timelineTimeMs', 'version'] });
  const looseStateArb = fc.record({
    engine: fc.constantFrom(...ENGINES, 'webgl2', 'Paper', '', undefined, 7),
    frame: numberLike,
    timelineTimeMs: numberLike,
    version: fc.constantFrom(0, 1, 2, 3, '2', undefined),
    ...optionalFields,
  }, { requiredKeys: [] });
  const savedValueArb = fc.oneof(
    { arbitrary: validStateArb, weight: 4 },
    { arbitrary: looseStateArb, weight: 2 },
    { arbitrary: fc.anything(), weight: 1 },
  );

  const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
  const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

  /** The documented contract, written independently of the implementation. */
  function expectedState(value: unknown): LiveMaterialFrameState | undefined {
    if (typeof value !== 'object' || value === null) return undefined;
    const saved = value as Record<string, unknown>;
    const engine = saved.engine as LiveMaterialFrameState['engine'];
    if (!ENGINES.includes(engine)) return undefined;
    if (!(saved.version === 2 || (saved.version === 1 && engine === 'paper'))) return undefined;
    if (!finite(saved.frame) || !finite(saved.timelineTimeMs)) return undefined;
    const state: LiveMaterialFrameState = { engine, frame: saved.frame, timelineTimeMs: Math.max(0, saved.timelineTimeMs), version: 2 };
    if (typeof saved.materialId === 'string' && saved.materialId.length <= 160) state.materialId = saved.materialId;
    const pointer = saved.pointer as { x?: unknown; y?: unknown } | null | undefined;
    if (pointer && finite(pointer.x) && finite(pointer.y)) state.pointer = { x: clamp01(pointer.x), y: clamp01(pointer.y) };
    if (finite(saved.loopDurationMs) && saved.loopDurationMs > 0) state.loopDurationMs = saved.loopDurationMs;
    return state;
  }

  it('normalizes every engine to a version 2 anchor and rejects everything else', () => {
    fc.assert(fc.property(savedValueArb, (value) => {
      expect(normalizeLiveMaterialFrameState(value)).toStrictEqual(expectedState(value));
    }));
  });
});

describe('bug eb50fc0-l: capture sees and holds back uncommitted drag previews', () => {
  const KEYS = ['speed', 'brightness', 'frequency', 'colorA'] as const;
  type Key = (typeof KEYS)[number];
  const settingsArb = fc.record({
    brightness: fc.double({ max: 2, min: 0, noNaN: true }),
    colorA: fc.constantFrom('#2F6BFF', '#FF810A'),
    frequency: fc.double({ max: 10, min: 0, noNaN: true }),
    speed: fc.double({ max: 2, min: 0, noNaN: true }),
  }).map((overrides): LiveMaterialSettings => ({ ...DEFAULT_LIVE_MATERIAL_SETTINGS, ...overrides }));
  const changed = (settings: LiveMaterialSettings, key: Key) => key === 'colorA'
    ? (settings.colorA === '#2F6BFF' ? '#FF810A' : '#2F6BFF')
    : settings[key] + 0.5;
  const caseArb = fc.record({
    captureTimeMs: fc.option(fc.double({ max: 1e5, min: 0, noNaN: true })),
    pattern: fc.option(fc.record({ base: fc.constantFrom('clamped', 'raw', 'other'), value: fc.constantFrom('clamped', 'other') })),
    patternScale: fc.oneof(fc.double(), fc.double({ max: 12, min: 0, noNaN: true })),
    settings: settingsArb,
    settingsPreview: fc.option(fc.record({
      edits: fc.array(fc.record({ change: fc.boolean(), key: fc.constantFrom(...KEYS) }), { maxLength: 4 }),
      sameBase: fc.boolean(),
    })),
    time: fc.option(fc.record({ base: fc.constantFrom('capture', 'other'), value: fc.double({ noNaN: true }) })),
  });

  it('reports an uncommitted settings, pattern-scale or time preview exactly as documented', () => {
    fc.assert(fc.property(caseArb, ({ captureTimeMs, pattern, patternScale, settings, settingsPreview, time }) => {
      const settingsDraft = settingsPreview && {
        base: settingsPreview.sameBase ? settings : { ...settings },
        value: Object.fromEntries(settingsPreview.edits.map(({ change, key }) => [key, change ? changed(settings, key) : settings[key]])),
      };
      const zoom = clampShaderZoom(patternScale);
      const patternDraft = pattern && {
        base: pattern.base === 'clamped' ? zoom : pattern.base === 'raw' ? patternScale : zoom + 1,
        value: pattern.value === 'clamped' ? zoom : zoom + 0.25,
      };
      const timeDraft = time && {
        base: time.base === 'capture' ? captureTimeMs : captureTimeMs === null ? 0 : null,
        value: time.value,
      };
      const settingsDirty = settingsDraft !== null && settingsDraft.base === settings
        && Object.entries(settingsDraft.value).some(([key, value]) => settings[key as Key] !== value);
      const patternDirty = patternDraft !== null && patternDraft.base === zoom && patternDraft.value !== zoom;
      const timeDirty = timeDraft !== null && timeDraft.base === captureTimeMs;
      expect(hasUncommittedShaderPreview(settingsDraft, settings, patternDraft, patternScale, timeDraft, captureTimeMs))
        .toBe(settingsDirty || patternDirty || timeDirty);
    }));
  });

  // Names are never empty: an empty channel is not a channel, and the hold ignores it.
  const NAMES = ['canvas-one', 'canvas-two', 'design-lab', 'asset-3'] as const;
  const previewArb = fc.record({ kind: fc.constantFrom('settings', 'pattern', 'time', 'clear'), name: fc.constantFrom(...NAMES) });
  const EVENTS = [LIVE_MATERIAL_SETTINGS_PREVIEW_EVENT, LIVE_MATERIAL_PATTERN_SCALE_PREVIEW_EVENT, LIVE_MATERIAL_TIME_PREVIEW_EVENT];
  function dispatch({ kind, name }: { kind: string; name: string }) {
    if (kind === 'settings') previewLiveMaterialSettings(name, { speed: 1.25 });
    else if (kind === 'pattern') previewLiveMaterialPatternScale(name, 2);
    else if (kind === 'time') previewLiveMaterialTime(name, 640);
    else clearLiveMaterialTimePreview(name);
  }

  it('stops held channel and group previews before earlier listeners, and releases them', () => {
    fc.assert(fc.property(
      fc.subarray([...NAMES]), fc.subarray([...NAMES]), fc.array(previewArb, { maxLength: 10, minLength: 1 }),
      (channels, groups, previews) => {
        let received = 0;
        const listener = () => { received += 1; };
        EVENTS.forEach((type) => window.addEventListener(type, listener));
        const release = holdLiveMaterialPreviews(channels, groups);
        try {
          for (const preview of previews) {
            const before = received;
            dispatch(preview);
            const held = preview.kind === 'settings' || preview.kind === 'pattern'
              ? channels.includes(preview.name)
              : groups.includes(preview.name);
            expect(received - before).toBe(held ? 0 : 1);
          }
          release();
          for (const preview of previews) {
            const before = received;
            dispatch(preview);
            expect(received - before).toBe(1);
          }
        } finally {
          release();
          EVENTS.forEach((type) => window.removeEventListener(type, listener));
        }
      },
    ));
  });
});
