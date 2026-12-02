import { describe, expect, it, vi } from 'vitest';

import {
  captureBrowserTab,
  classifyDisplayMediaError,
  frameToBlob,
  isBlankFrame,
  letterboxCrop,
  tabCaptureUnavailableReason,
  TabCaptureError,
  type TabCaptureEnvironment,
} from '../uiCaptureTab';

type Rgba = readonly [number, number, number, number];

/** A width × height RGBA frame filled with `ground`, with `paint` drawn over the given rect. */
function frame(width: number, height: number, ground: Rgba, paint?: { color: Rgba; height: number; width: number; x: number; y: number }) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inside = paint && x >= paint.x && x < paint.x + paint.width && y >= paint.y && y < paint.y + paint.height;
      data.set(inside ? paint.color : ground, (y * width + x) * 4);
    }
  }
  return { data, height, width };
}

const BLACK: Rgba = [0, 0, 0, 255];
const WHITE: Rgba = [255, 255, 255, 255];
const PAGE: Rgba = [240, 238, 230, 255];

describe('tab capture frames', () => {
  it('treats transparent and black frames as blank, and any visible content as a frame', () => {
    expect(isBlankFrame(frame(40, 30, [0, 0, 0, 0]))).toBe(true);
    expect(isBlankFrame(frame(40, 30, BLACK))).toBe(true);
    expect(isBlankFrame(frame(40, 30, [3, 2, 4, 255]))).toBe(true);
    expect(isBlankFrame({ data: new Uint8ClampedArray(), height: 0, width: 0 })).toBe(true);
    // A plain light page is what the tab shows.
    expect(isBlankFrame(frame(40, 30, WHITE))).toBe(false);
    expect(isBlankFrame(frame(40, 30, BLACK, { color: PAGE, height: 4, width: 4, x: 20, y: 12 }))).toBe(false);
  });

  it('crops centered letterbox and pillarbox bands', () => {
    // A 16:9 frame holding a 4:3 tab: pillar bands of 20 px on each side.
    expect(letterboxCrop(frame(160, 90, BLACK, { color: PAGE, height: 90, width: 120, x: 20, y: 0 }))).toEqual({ height: 90, width: 120, x: 20, y: 0 });
    // A wide tab in a 4:3 frame: letterbox bands of 15 px top and bottom.
    expect(letterboxCrop(frame(120, 90, BLACK, { color: PAGE, height: 60, width: 120, x: 0, y: 15 }))).toEqual({ height: 60, width: 120, x: 0, y: 15 });
    // Odd sizes leave one band a pixel larger.
    expect(letterboxCrop(frame(101, 50, BLACK, { color: PAGE, height: 50, width: 80, x: 10, y: 0 }))).toEqual({ height: 50, width: 80, x: 10, y: 0 });
  });

  it('keeps dark pages, one-sided margins, unbanded frames and all-black frames whole', () => {
    expect(letterboxCrop(frame(160, 90, PAGE))).toEqual({ height: 90, width: 160, x: 0, y: 0 });
    // A black margin on the left only is page content, not a band.
    expect(letterboxCrop(frame(160, 90, BLACK, { color: PAGE, height: 90, width: 140, x: 20, y: 0 }))).toEqual({ height: 90, width: 160, x: 0, y: 0 });
    // Uneven margins are layout, not a centered band.
    expect(letterboxCrop(frame(160, 90, BLACK, { color: PAGE, height: 90, width: 100, x: 10, y: 0 }))).toEqual({ height: 90, width: 160, x: 0, y: 0 });
    expect(letterboxCrop(frame(160, 90, BLACK))).toEqual({ height: 90, width: 160, x: 0, y: 0 });
  });

  it('encodes a canvas as a PNG blob and rejects an empty encode', async () => {
    const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const toBlob = vi.fn((callback: BlobCallback, type?: string) => callback(type === 'image/png' ? png : null));
    await expect(frameToBlob({ toBlob })).resolves.toBe(png);
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png');
    await expect(frameToBlob({ toBlob: (callback) => callback(null) })).rejects.toThrow(/could not be encoded/);
  });
});

describe('tab capture picker', () => {
  it('reports a browser without getDisplayMedia', () => {
    expect(tabCaptureUnavailableReason({ mediaDevices: undefined as never })).toMatch(/cannot share a tab/);
    expect(tabCaptureUnavailableReason({ mediaDevices: { getDisplayMedia: () => Promise.reject() } as never })).toBeNull();
  });

  it('reads a dismissed picker as a cancel and names real refusals', () => {
    expect(classifyDisplayMediaError(new DOMException('Permission denied', 'NotAllowedError'))).toBe('cancelled');
    const system = classifyDisplayMediaError(new DOMException('Permission denied by system', 'NotAllowedError'));
    expect(system).toBeInstanceOf(TabCaptureError);
    expect((system as Error).message).toMatch(/screen recording/);
    expect(classifyDisplayMediaError(new DOMException('', 'NotReadableError'))).toBeInstanceOf(TabCaptureError);
    expect(classifyDisplayMediaError(new Error('boom'))).toMatchObject({ message: expect.stringMatching(/boom/) });
  });

  function fakeEnvironment(frames: ReturnType<typeof frame>[], options: { getDisplayMedia?: () => Promise<MediaStream> } = {}) {
    const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
    const stream = { getTracks: () => tracks } as unknown as MediaStream;
    let drawn = 0;
    const first = frames[0]!;
    const context = {
      drawImage: vi.fn(),
      getImageData: () => frames[Math.min(drawn++, frames.length - 1)]!,
    };
    const canvas = {
      getContext: () => context,
      height: 0,
      toBlob: (callback: BlobCallback) => callback(new Blob([new Uint8Array([1])], { type: 'image/png' })),
      width: 0,
    };
    const video = {
      pause: vi.fn(),
      play: () => Promise.resolve(),
      readyState: 4,
      requestVideoFrameCallback: (callback: () => void) => queueMicrotask(callback),
      srcObject: null as MediaStream | null,
      videoHeight: first.height,
      videoWidth: first.width,
    };
    const environment: TabCaptureEnvironment = {
      createCanvas: () => canvas as unknown as HTMLCanvasElement,
      createVideo: () => video as unknown as HTMLVideoElement,
      mediaDevices: { getDisplayMedia: vi.fn(options.getDisplayMedia ?? (() => Promise.resolve(stream))) },
    };
    return { environment, tracks, video };
  }

  it('skips blank first frames, returns the frame and stops every track', async () => {
    const { environment, tracks, video } = fakeEnvironment([frame(16, 9, BLACK), frame(16, 9, PAGE)]);
    const result = await captureBrowserTab({ environment });
    expect(result).toMatchObject({ height: 9, width: 16 });
    expect(result?.blob.type).toBe('image/png');
    for (const track of tracks) expect(track.stop).toHaveBeenCalled();
    expect(video.srcObject).toBeNull();
    const [request] = vi.mocked(environment.mediaDevices.getDisplayMedia).mock.calls[0]!;
    expect(request).toMatchObject({ audio: false, preferCurrentTab: false, video: { displaySurface: 'browser' } });
  });

  it('reports a tab that stays blank and still stops the stream', async () => {
    const { environment, tracks } = fakeEnvironment([frame(16, 9, BLACK)]);
    await expect(captureBrowserTab({ attempts: 3, environment })).rejects.toThrow(/stayed blank/);
    for (const track of tracks) expect(track.stop).toHaveBeenCalled();
  });

  it('stops the stream when drawing throws', async () => {
    const { environment, tracks, video } = fakeEnvironment([frame(16, 9, PAGE)]);
    video.play = () => Promise.reject(new Error('play failed'));
    await expect(captureBrowserTab({ environment })).rejects.toThrow(/play failed/);
    for (const track of tracks) expect(track.stop).toHaveBeenCalled();
  });

  it('resolves null when the user closes the picker', async () => {
    const { environment } = fakeEnvironment([frame(16, 9, PAGE)], {
      getDisplayMedia: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
    });
    await expect(captureBrowserTab({ environment })).resolves.toBeNull();
  });
});
