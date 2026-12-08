// Takes one still of a browser tab for a UI capture. The Screen Capture API lets the user pick a
// tab; the Studio reads one real frame at the track's own resolution, stops the stream at once so
// the browser's sharing indicator goes away, and hands the frame to the same path a file takes.
// A page cannot read another site's pixels any other way, so there is no URL field.

/** Why tab capture is unavailable here, or null when the browser can offer it. */
export function tabCaptureUnavailableReason(nav: Pick<Navigator, 'mediaDevices'> | undefined = globalThis.navigator): string | null {
  if (typeof nav?.mediaDevices?.getDisplayMedia !== 'function') return 'This browser cannot share a tab. Use desktop Chrome or Edge.';
  return null;
}

type Pixels = { data: ArrayLike<number>; height: number; width: number };

const BLACK = 6;

/**
 * True when a frame carries nothing yet: every sampled pixel is transparent or black. Browsers can
 * deliver such a frame before the tab's first paint reaches the stream. A uniform light frame is
 * what the tab shows, so it counts as content.
 */
export function isBlankFrame({ data, height, width }: Pixels, samples = 64): boolean {
  if (width < 1 || height < 1) return true;
  const stepX = Math.max(1, Math.floor(width / samples));
  const stepY = Math.max(1, Math.floor(height / samples));
  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      const i = (y * width + x) * 4;
      if (data[i + 3]! > BLACK && Math.max(data[i]!, data[i + 1]!, data[i + 2]!) > BLACK) return false;
    }
  }
  return true;
}

function isBlack(data: ArrayLike<number>, i: number) {
  return data[i]! <= BLACK && data[i + 1]! <= BLACK && data[i + 2]! <= BLACK;
}

function rowIsBlack({ data, width }: Pixels, y: number, from = 0, to = width) {
  for (let x = from; x < to; x += 1) if (!isBlack(data, (y * width + x) * 4)) return false;
  return true;
}

function columnIsBlack({ data, width }: Pixels, x: number, from: number, to: number) {
  for (let y = from; y < to; y += 1) if (!isBlack(data, (y * width + x) * 4)) return false;
  return true;
}

/** Counts the black rows or columns from one edge, stopping at the first one with content. */
function band(length: number, isBand: (index: number) => boolean) {
  let count = 0;
  while (count < length && isBand(count)) count += 1;
  return count;
}

export type FrameRect = { height: number; width: number; x: number; y: number };

/**
 * The frame without the black letterbox or pillarbox bands a browser adds when it fits a tab into
 * a frame of another shape. Bands come in centered pairs, so a pair counts only when both sides
 * are black to the edge and match within 2 pixels; a dark page with one black margin, or margins
 * of different widths, keeps its pixels. A frame that is all black is returned whole.
 */
export function letterboxCrop(frame: Pixels): FrameRect {
  const whole = { height: frame.height, width: frame.width, x: 0, y: 0 };
  const { height, width } = frame;
  if (width < 8 || height < 8) return whole;
  const top = band(height, (y) => rowIsBlack(frame, y));
  if (top === height) return whole;
  const bottom = band(height, (y) => rowIsBlack(frame, height - 1 - y));
  const bars = top > 0 && Math.abs(top - bottom) <= 2;
  const y0 = bars ? top : 0;
  const y1 = bars ? height - bottom : height;
  const left = band(width, (x) => columnIsBlack(frame, x, y0, y1));
  const right = band(width, (x) => columnIsBlack(frame, width - 1 - x, y0, y1));
  const pillars = left > 0 && Math.abs(left - right) <= 2;
  const x0 = pillars ? left : 0;
  const x1 = pillars ? width - right : width;
  return { height: y1 - y0, width: x1 - x0, x: x0, y: y0 };
}

/** A canvas as a PNG Blob, rejecting rather than resolving null when the browser cannot encode it. */
export function frameToBlob(canvas: Pick<HTMLCanvasElement, 'toBlob'>): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob && blob.size > 0) resolve(blob);
      else reject(new Error('The tab frame could not be encoded as PNG.'));
    }, 'image/png');
  });
}

export type TabCaptureResult = { blob: Blob; height: number; width: number };

/** Thrown for a failure worth telling the user about. A cancelled picker resolves null instead. */
export class TabCaptureError extends Error {
  override name = 'TabCaptureError';
}

/**
 * Sorts a getDisplayMedia rejection. Browsers report both a dismissed picker and a refusal as
 * NotAllowedError; only an operating-system or policy refusal names itself, so everything else
 * reads as the user closing the picker.
 */
export function classifyDisplayMediaError(error: unknown): 'cancelled' | TabCaptureError {
  const { message = '', name = '' } = typeof error === 'object' && error !== null ? error as { message?: string; name?: string } : {};
  if (name === 'NotAllowedError') {
    if (/system/i.test(message)) {
      return new TabCaptureError('The system blocked screen sharing. Allow screen recording for this browser in its privacy settings, then try again.');
    }
    if (/polic/i.test(message)) return new TabCaptureError('This page is not allowed to share a tab here.');
    return 'cancelled';
  }
  if (name === 'NotFoundError') return new TabCaptureError('No tab or screen was available to share.');
  if (name === 'NotReadableError') return new TabCaptureError('The browser could not read the shared tab. Try again, or pick another tab.');
  if (name === 'InvalidStateError') return new TabCaptureError('Start a tab capture from a click in the Studio.');
  return new TabCaptureError(message ? `The tab could not be shared: ${message}` : 'The tab could not be shared.');
}

export type TabCaptureEnvironment = {
  createCanvas: () => HTMLCanvasElement;
  createVideo: () => HTMLVideoElement;
  mediaDevices: Pick<MediaDevices, 'getDisplayMedia'>;
};

function browserEnvironment(): TabCaptureEnvironment {
  return {
    createCanvas: () => document.createElement('canvas'),
    createVideo: () => document.createElement('video'),
    mediaDevices: navigator.mediaDevices,
  };
}

/** Resolves after the video presents its next frame, or after 120 ms where frame callbacks are missing. */
function nextFrame(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve) => {
    if (typeof video.requestVideoFrameCallback === 'function') {
      const timer = setTimeout(resolve, 500);
      video.requestVideoFrameCallback(() => {
        clearTimeout(timer);
        resolve();
      });
    } else setTimeout(resolve, 120);
  });
}

function waitForMetadata(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 2 && video.videoWidth > 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new TabCaptureError('The shared tab sent no picture. Try again, or pick another tab.'));
    }, 5000);
    const done = () => {
      if (video.videoWidth < 1) return;
      cleanup();
      resolve();
    };
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener('loadeddata', done);
      video.removeEventListener('resize', done);
    };
    video.addEventListener('loadeddata', done);
    video.addEventListener('resize', done);
  });
}

/**
 * Asks the user for a tab and returns one frame of it as a PNG, or null when they close the picker.
 * Every track stops before this settles, whether it resolves or throws.
 */
export async function captureBrowserTab({
  attempts = 8,
  environment = browserEnvironment(),
}: { attempts?: number; environment?: TabCaptureEnvironment } = {}): Promise<TabCaptureResult | null> {
  const options = {
    audio: false,
    // Keep the Studio in front; the picked tab still renders while it is captured.
    ...tabCaptureController(),
    preferCurrentTab: false,
    selfBrowserSurface: 'exclude',
    surfaceSwitching: 'exclude',
    systemAudio: 'exclude',
    video: { displaySurface: 'browser' },
  } as DisplayMediaStreamOptions;
  let stream: MediaStream;
  try {
    stream = await environment.mediaDevices.getDisplayMedia(options);
  } catch (error) {
    const outcome = classifyDisplayMediaError(error);
    if (outcome === 'cancelled') return null;
    throw outcome;
  }
  const video = environment.createVideo();
  try {
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    await waitForMetadata(video);
    const canvas = environment.createCanvas();
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new TabCaptureError('The tab could not be captured. Canvas rendering is unavailable in this browser.');
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      // loadeddata means a frame is ready; later attempts wait for a newer one.
      if (attempt > 0) await nextFrame(video);
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (width < 1 || height < 1) continue;
      canvas.width = width;
      canvas.height = height;
      context.drawImage(video, 0, 0, width, height);
      const pixels = context.getImageData(0, 0, width, height);
      if (isBlankFrame(pixels)) continue;
      // The frame is in hand: stop sharing before the slower crop and encode.
      stopTracks(stream);
      const crop = letterboxCrop(pixels);
      const out = crop.width === width && crop.height === height ? canvas : cropCanvas(environment, canvas, crop);
      return { blob: await frameToBlob(out), height: crop.height, width: crop.width };
    }
    throw new TabCaptureError('The shared tab stayed blank. Show the tab once, then try again.');
  } finally {
    stopTracks(stream);
    video.pause();
    video.srcObject = null;
  }
}

/** Chrome's CaptureController, which TypeScript's DOM library does not declare yet. */
type FocusController = { setFocusBehavior?: (behavior: 'focus-captured-surface' | 'no-focus-change') => void };

/** `{ controller }` asking Chrome to keep the Studio in front, or nothing where the browser lacks it. */
function tabCaptureController(): { controller?: FocusController } {
  const CaptureController = (globalThis as { CaptureController?: new () => FocusController }).CaptureController;
  if (typeof CaptureController !== 'function') return {};
  const controller = new CaptureController();
  // Chrome only lets this be set before the picker resolves.
  try {
    controller.setFocusBehavior?.('no-focus-change');
  } catch {
    // An older browser without focus control switches to the shared tab, which is fine.
  }
  return { controller };
}

function cropCanvas(environment: TabCaptureEnvironment, source: HTMLCanvasElement, crop: FrameRect) {
  const canvas = environment.createCanvas();
  canvas.width = crop.width;
  canvas.height = crop.height;
  canvas.getContext('2d')?.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
  return canvas;
}

function stopTracks(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}
