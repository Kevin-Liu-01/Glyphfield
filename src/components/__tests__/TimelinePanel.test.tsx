// @vitest-environment happy-dom
import { act, type ComponentProps, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyAnimationAudioState } from '@/lib/animationAudio';
import type { StudioSource } from '@/lib/renderFrame';
import { DEFAULT_SETTINGS } from '@/lib/studio';

vi.mock('gt-next', () => ({ T: ({ children }: { children: ReactNode }) => children,
  useGT: () => (message: string) => message, useLocale: () => 'en-US', useVersionId: () => 'test' }));
vi.mock('@/components/AnimationTimelinePreview', () => ({ default: () => null }));
import TimelinePanel from '@/components/TimelinePanel';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

describe('Animation export playback lock', () => {
  let container: HTMLDivElement;
  let root: Root;
  let props: ComponentProps<typeof TimelinePanel>;
  beforeEach(() => {
    container = document.createElement('div'); document.body.append(container);
    root = createRoot(container);
    props = { audio: createEmptyAnimationAudioState(), currentMsRef: { current: 500 }, isPlaying: false,
      onAudioClipChange: vi.fn(), onAudioFiles: vi.fn(), onAudioMutedChange: vi.fn(), onAudioRemoveClip: vi.fn(),
      onAudioSelectedClipChange: vi.fn(), onAudioSplitClip: vi.fn(), onAudioVolumeChange: vi.fn(),
      onPlayChange: vi.fn(), onRateChange: vi.fn(), onSeek: vi.fn(), onSelectSource: vi.fn(),
      onSelectTransition: vi.fn(), playbackRate: 1, previewSources: [], selectedAudioClipId: null,
      selectedSourceId: null, selectedTransitionIndex: null, settings: { ...DEFAULT_SETTINGS, fps: 10 },
      subscribeToPlayhead: () => () => {}, sources: [], totalMs: 1000, transitionSettings: [] };
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); });

  it('disables native controls and ignores custom playhead keys without moving the visible clock', () => {
    act(() => root.render(<TimelinePanel {...props} disabled />));
    const play = container.querySelector<HTMLButtonElement>('[aria-label="Play preview"]')!;
    const range = container.querySelector<HTMLInputElement>('[aria-label="Timeline playhead"]')!;
    const handle = container.querySelector<HTMLElement>('[aria-label="Storyboard playhead"]')!;
    expect(play.disabled).toBe(true);
    expect(range.disabled).toBe(true);
    expect(handle.getAttribute('aria-disabled')).toBe('true');
    act(() => { play.click(); handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); });
    expect(props.onPlayChange).not.toHaveBeenCalled();
    expect(props.onSeek).not.toHaveBeenCalled();
    expect(range.value).toBe('500');
    act(() => root.render(<TimelinePanel {...props} disabled={false} />));
    act(() => handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })));
    expect(props.onSeek).toHaveBeenLastCalledWith(1000);
    act(() => play.click());
    expect(props.onPlayChange).toHaveBeenLastCalledWith(true);
  });

  it('does not apply a previously queued pointer sample after export locks playback', () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => { frames.push(callback); return frames.length; });
    act(() => root.render(<TimelinePanel {...props} />));
    const handle = container.querySelector<HTMLElement>('[aria-label="Storyboard playhead"]')!;
    handle.setPointerCapture = vi.fn(); handle.hasPointerCapture = () => false;
    act(() => handle.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: 10, bubbles: true })));
    act(() => handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 80, bubbles: true })));
    const before = vi.mocked(props.onSeek).mock.calls.length;
    expect(before).toBeGreaterThan(0);
    act(() => root.render(<TimelinePanel {...props} disabled />));
    act(() => frames.splice(0).forEach((callback) => callback(50)));
    expect(props.onSeek).toHaveBeenCalledTimes(before);
  });
});

describe('Timeline playhead updates during playback', () => {
  let container: HTMLDivElement;
  let root: Root;
  let publish: (timeMs: number) => void = () => {};
  beforeEach(() => {
    container = document.createElement('div'); document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); });

  it('rewrites the readout text in place, 15 times a second, with a stepped screen-reader value', () => {
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const props: ComponentProps<typeof TimelinePanel> = { audio: createEmptyAnimationAudioState(), currentMsRef: { current: 0 }, isPlaying: true,
      onAudioClipChange: vi.fn(), onAudioFiles: vi.fn(), onAudioMutedChange: vi.fn(), onAudioRemoveClip: vi.fn(),
      onAudioSelectedClipChange: vi.fn(), onAudioSplitClip: vi.fn(), onAudioVolumeChange: vi.fn(),
      onPlayChange: vi.fn(), onRateChange: vi.fn(), onSeek: vi.fn(), onSelectSource: vi.fn(),
      onSelectTransition: vi.fn(), playbackRate: 1, previewSources: [], selectedAudioClipId: null,
      selectedSourceId: null, selectedTransitionIndex: null, settings: { ...DEFAULT_SETTINGS, fps: 10 },
      subscribeToPlayhead: (listener) => { publish = listener; return () => {}; }, sources: [], totalMs: 1000, transitionSettings: [] };
    act(() => root.render(<TimelinePanel {...props} />));
    const output = container.querySelector('output')!;
    const text = output.firstChild;
    const handle = container.querySelector<HTMLElement>('[aria-label="Storyboard playhead"]')!;

    now += 100; publish(120);
    expect(output.textContent).toBe('0.12s / 1.00s');
    // A playback frame inside the readout interval moves only the playhead.
    now += 16; publish(136);
    expect(output.textContent).toBe('0.12s / 1.00s');
    now += 60; publish(196);
    expect(output.textContent).toBe('0.20s / 1.00s');
    // Replacing the text node would be a DOM insertion that re-runs every :has() rule up the tree.
    expect(output.firstChild).toBe(text);
    expect(handle.getAttribute('aria-valuenow')).toBe('0');
    now += 100; publish(260);
    expect(handle.getAttribute('aria-valuenow')).toBe('250');
  });
});

describe('Timeline context menu', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div'); document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); });

  it('gives a transition its own start time, not the start of the scene before it', () => {
    const sources: StudioSource[] = ['One', 'Two', 'Three'].map((text, index) => ({ id: `text-${index}`, kind: 'text', text }));
    const props: ComponentProps<typeof TimelinePanel> = { audio: createEmptyAnimationAudioState(), currentMsRef: { current: 0 }, isPlaying: false,
      onAudioClipChange: vi.fn(), onAudioFiles: vi.fn(), onAudioMutedChange: vi.fn(), onAudioRemoveClip: vi.fn(),
      onAudioSelectedClipChange: vi.fn(), onAudioSplitClip: vi.fn(), onAudioVolumeChange: vi.fn(),
      onPlayChange: vi.fn(), onRateChange: vi.fn(), onSeek: vi.fn(), onSelectSource: vi.fn(),
      onSelectTransition: vi.fn(), playbackRate: 1, previewSources: sources, selectedAudioClipId: null,
      selectedSourceId: null, selectedTransitionIndex: null, settings: { ...DEFAULT_SETTINGS, fps: 10, holdMs: 1000, transitionMs: 500 },
      subscribeToPlayhead: () => () => {}, sources, totalMs: 4500, transitionSettings: [] };
    act(() => root.render(<TimelinePanel {...props} />));
    const menuDetail = (trigger: string) => {
      const target = container.querySelectorAll<HTMLElement>(`[data-studio-context-trigger="${trigger}"]`)[1]!;
      act(() => target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 40, clientY: 40 })));
      return document.querySelector('[role="menu"] .studio-context-menu__header span')?.textContent;
    };
    // Scene 2 starts at 1.5s and holds for 1s, so its transition into scene 3 starts at 2.5s.
    expect(menuDetail('timeline-frame')).toBe('1.50s on master timeline');
    expect(menuDetail('timeline-transition')).toBe('2.50s on master timeline');
  });
});
