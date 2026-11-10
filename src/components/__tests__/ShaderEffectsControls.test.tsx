// @vitest-environment happy-dom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('gt-next', () => ({
  T: ({ children }: { children: ReactNode }) => children,
  useGT: () => (message: string, values?: Record<string, unknown>) => message.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? '')),
}));
vi.mock('@/hooks/useCachedGT', () => ({
  useCachedGT: () => (message: string, values?: Record<string, unknown>) => message.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? '')),
}));
import ShaderEffectsControls from '@/components/ShaderEffectsControls';
import { loadShaderEffectsProps } from '@/lib/shaderEffects';

const PALETTE = { colorA: '#101010', colorB: '#808080', colorC: '#f0f0f0' };
const EFFECT = 'shader-effects-angular-blur';

describe('ShaderEffectsControls edits', () => {
  let container: HTMLDivElement;
  let root: Root;
  const commits = vi.fn();
  const previews = vi.fn();

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    // The controls render from this lazily loaded module. Load it before the timers are faked.
    await loadShaderEffectsProps();
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  async function render(preview: boolean) {
    await act(() => root.render(
      <ShaderEffectsControls
        layerSource
        materialId={EFFECT}
        onChange={commits}
        onPreview={preview ? previews : undefined}
        palette={PALETTE}
        value={{}}
      />
    ));
    return container.querySelector<HTMLInputElement>('input[aria-label="Effect Blur Intensity"]')!;
  }

  function inputValue(input: HTMLInputElement, value: number) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(value));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function pointer(input: HTMLInputElement, type: string) {
    input.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: 10, clientY: 10, isPrimary: true, pointerId: 7 }));
  }

  it('previews a dragged number and commits it once on release', async () => {
    const input = await render(true);
    expect(input.value).toBe('20');
    await act(() => {
      pointer(input, 'pointerdown');
      inputValue(input, 30);
      inputValue(input, 45);
    });
    expect(commits).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTime(16));
    expect(previews).toHaveBeenCalledExactlyOnceWith({ intensity: 45 });
    expect(commits).not.toHaveBeenCalled();

    await act(() => {
      inputValue(input, 60);
      pointer(input, 'pointerup');
    });
    expect(previews).toHaveBeenLastCalledWith({ intensity: 60 });
    expect(commits).toHaveBeenCalledExactlyOnceWith({ intensity: 60 });
  });

  it('previews one axis of a position inside the whole position', async () => {
    await render(true);
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Effect Center Position X"]')!;
    await act(() => {
      pointer(input, 'pointerdown');
      inputValue(input, 0.75);
    });
    await act(() => vi.advanceTimersByTime(16));
    expect(previews).toHaveBeenCalledExactlyOnceWith({ center: { x: 0.75, y: 0.5 } });
    expect(commits).not.toHaveBeenCalled();
    await act(() => pointer(input, 'pointerup'));
    expect(commits).toHaveBeenCalledExactlyOnceWith({ center: { x: 0.75, y: 0.5 } });
  });

  it('commits every input event when the host gives no preview handler', async () => {
    const input = await render(false);
    await act(() => {
      inputValue(input, 30);
      inputValue(input, 45);
    });
    expect(commits).toHaveBeenCalledTimes(2);
    expect(commits).toHaveBeenLastCalledWith({ intensity: 45 });
    expect(previews).not.toHaveBeenCalled();
  });
});
