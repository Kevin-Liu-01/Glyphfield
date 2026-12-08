// @vitest-environment happy-dom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('gt-next', () => ({ T: ({ children }: { children: ReactNode }) => children, useGT: () => (message: string) => message }));
import { LottieMarkerControls } from '@/components/LottieEditorPanels';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

describe('Lottie marker controls', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div'); document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); });

  function renderMarkers(editable: boolean) {
    act(() => root.render(
      <LottieMarkerControls editable={editable} markers={[]} onAddMarker={vi.fn()} onPlayMarker={vi.fn()} onRemoveMarker={vi.fn()} onRenameMarker={vi.fn()} />
    ));
    return {
      addButton: container.querySelector('[aria-label="Add marker at the current frame"]'),
      text: container.textContent,
    };
  }

  it('offers no marker-adding step for a .lottie file without markers', () => {
    const { addButton, text } = renderMarkers(false);
    expect(addButton).toBeNull();
    expect(text).toBe('This .lottie file has no markers. Import the JSON version to add them.');
  });

  it('keeps the add-at-current-frame empty state for an editable JSON animation', () => {
    const { addButton, text } = renderMarkers(true);
    expect(addButton).not.toBeNull();
    expect(text).toContain('Add one at the current frame');
  });
});
