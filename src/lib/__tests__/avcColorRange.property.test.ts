import { describe, expect, it, vi } from 'vitest';

import { reconcileAvcColorRange } from '../avcColorRange';
import { encodeCanvasMp4 } from '../canvasExport';
import { fc } from './property';

/** What the mocked encoder emits, and what the mocked muxer received after onEncodedPacket ran. */
const encoder = vi.hoisted(() => ({
  emitted: undefined as EncodedVideoChunkMetadata | undefined,
  muxed: [] as Array<EncodedVideoChunkMetadata | undefined>,
}));

vi.mock('mediabunny', () => ({
  AudioBufferSource: class { async add() {} },
  BufferTarget: class { buffer = new ArrayBuffer(4); },
  CanvasSource: class {
    constructor(_canvas: unknown, private readonly options: {
      onEncodedPacket?: (packet: unknown, metadata: EncodedVideoChunkMetadata | undefined) => void;
    }) {}

    async add() {
      const metadata = structuredClone(encoder.emitted);
      this.options.onEncodedPacket?.({}, metadata);
      encoder.muxed.push(metadata);
    }
  },
  Mp4OutputFormat: class {
    mimeType = 'video/mp4';
    getSupportedAudioCodecs() { return ['aac']; }
    getSupportedVideoCodecs() { return ['avc']; }
  },
  Output: class {
    addAudioTrack() {}
    addVideoTrack() {}
    async finalize() {}
    async start() {}
  },
  Quality: class {},
  getFirstEncodableAudioCodec: async () => 'aac',
  getFirstEncodableVideoCodec: async () => 'avc',
}));

// ---------------------------------------------------------------------------
// An H.264 sequence parameter set writer (ITU-T H.264 7.3.2.1.1 and E.1.1)
// ---------------------------------------------------------------------------

class BitWriter {
  readonly bits: number[] = [];

  u(value: number, count: number) {
    for (let index = count - 1; index >= 0; index -= 1) this.bits.push(Math.floor(value / 2 ** index) % 2);
  }

  flag(value: boolean) { this.u(value ? 1 : 0, 1); }

  ue(value: number) {
    const length = Math.floor(Math.log2(value + 1));
    this.u(0, length);
    this.u(value + 1, length + 1);
  }

  se(value: number) { this.ue(value > 0 ? 2 * value - 1 : -2 * value); }

  /** rbsp_trailing_bits, then the payload as bytes. */
  rbsp(): number[] {
    const bits = [...this.bits, 1];
    while (bits.length % 8) bits.push(0);
    return Array.from({ length: bits.length / 8 }, (_, byte) => bits.slice(byte * 8, byte * 8 + 8).reduce((value, bit) => value * 2 + bit, 0));
  }
}

/** Emulation prevention: a 0x03 after two zero bytes whenever the next byte is 0x00 to 0x03. */
function escapeRbsp(rbsp: readonly number[]): number[] {
  const escaped: number[] = [];
  let zeros = 0;
  for (const byte of rbsp) {
    if (zeros === 2 && byte <= 3) {
      escaped.push(3);
      zeros = 0;
    }
    escaped.push(byte);
    zeros = byte === 0 ? zeros + 1 : 0;
  }
  return escaped;
}

const EXTENDED_PROFILES = [100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135] as const;

type ScalingList = Array<number | 'end'>;

type SpsModel = {
  constraintFlags: number;
  cropping: [number, number, number, number] | null;
  direct8x8: boolean;
  extended: {
    bitDepthChroma: number;
    bitDepthLuma: number;
    chromaFormat: number;
    qpprimeBypass: boolean;
    scalingLists: Array<ScalingList | null> | null;
    separateColourPlane: boolean;
  } | null;
  frameMbsOnly: boolean;
  gapsAllowed: boolean;
  heightInMapUnits: number;
  level: number;
  log2MaxFrameNum: number;
  maxRefFrames: number;
  mbAdaptive: boolean;
  nalRefIdc: number;
  pictureOrder: { log2MaxLsb: number; type: 0 } | { cycle: number[]; deltaAlwaysZero: boolean; nonRef: number; topBottom: number; type: 1 } | { type: 2 };
  profile: number;
  spsId: number;
  tailBits: number[];
  vui: {
    aspectRatio: { idc: number; sar: [number, number] } | null;
    overscan: boolean | null;
    signal: { colourDescription: [number, number, number] | null; format: number; fullRange: boolean } | null;
  } | null;
  widthInMbs: number;
};

function writeScalingList(bits: BitWriter, list: ScalingList, size: number) {
  let previous = 8;
  let next = 8;
  for (let index = 0; index < size; index += 1) {
    if (next !== 0) {
      const planned = list[index % list.length]!;
      const delta = planned === 'end' ? (previous <= 128 ? -previous : 256 - previous) : planned;
      bits.se(delta);
      next = ((previous + delta) % 256 + 256) % 256;
    }
    if (next !== 0) previous = next;
  }
}

function writeExtendedProfile(bits: BitWriter, extended: NonNullable<SpsModel['extended']>) {
  const { chromaFormat } = extended;
  bits.ue(chromaFormat);
  if (chromaFormat === 3) bits.flag(extended.separateColourPlane);
  bits.ue(extended.bitDepthLuma);
  bits.ue(extended.bitDepthChroma);
  bits.flag(extended.qpprimeBypass);
  bits.flag(extended.scalingLists !== null);
  if (!extended.scalingLists) return;
  for (let list = 0; list < (chromaFormat === 3 ? 12 : 8); list += 1) {
    const values = extended.scalingLists[list % extended.scalingLists.length] ?? null;
    bits.flag(values !== null);
    if (values) writeScalingList(bits, values, list < 6 ? 16 : 64);
  }
}

function writePictureOrder(bits: BitWriter, pictureOrder: SpsModel['pictureOrder']) {
  bits.ue(pictureOrder.type);
  if (pictureOrder.type === 0) bits.ue(pictureOrder.log2MaxLsb);
  else if (pictureOrder.type === 1) {
    bits.flag(pictureOrder.deltaAlwaysZero);
    bits.se(pictureOrder.nonRef);
    bits.se(pictureOrder.topBottom);
    bits.ue(pictureOrder.cycle.length);
    pictureOrder.cycle.forEach((offset) => bits.se(offset));
  }
}

/** vui_parameters() through video_signal_type; the rest of the VUI is never read for the range. */
function writeVui(bits: BitWriter, vui: NonNullable<SpsModel['vui']>) {
  bits.flag(vui.aspectRatio !== null);
  if (vui.aspectRatio) {
    bits.u(vui.aspectRatio.idc, 8);
    if (vui.aspectRatio.idc === 255) {
      bits.u(vui.aspectRatio.sar[0], 16);
      bits.u(vui.aspectRatio.sar[1], 16);
    }
  }
  bits.flag(vui.overscan !== null);
  if (vui.overscan !== null) bits.flag(vui.overscan);
  bits.flag(vui.signal !== null);
  if (vui.signal) {
    bits.u(vui.signal.format, 3);
    bits.flag(vui.signal.fullRange);
    bits.flag(vui.signal.colourDescription !== null);
    vui.signal.colourDescription?.forEach((value) => bits.u(value, 8));
  }
}

function spsNal(model: SpsModel): Uint8Array {
  const bits = new BitWriter();
  bits.u(model.profile, 8);
  bits.u(model.constraintFlags, 8);
  bits.u(model.level, 8);
  bits.ue(model.spsId);
  if (model.extended) writeExtendedProfile(bits, model.extended);
  bits.ue(model.log2MaxFrameNum);
  writePictureOrder(bits, model.pictureOrder);
  bits.ue(model.maxRefFrames);
  bits.flag(model.gapsAllowed);
  bits.ue(model.widthInMbs);
  bits.ue(model.heightInMapUnits);
  bits.flag(model.frameMbsOnly);
  if (!model.frameMbsOnly) bits.flag(model.mbAdaptive);
  bits.flag(model.direct8x8);
  bits.flag(model.cropping !== null);
  model.cropping?.forEach((offset) => bits.ue(offset));
  bits.flag(model.vui !== null);
  if (model.vui) writeVui(bits, model.vui);
  // Timing, HRD and bitstream restriction bits follow; the parser stops before them.
  model.tailBits.forEach((bit) => bits.u(bit, 1));
  return Uint8Array.from([(model.nalRefIdc << 5) | 7, ...escapeRbsp(bits.rbsp())]);
}

/** Annex E.2.1: an absent VUI or video_signal_type infers video_full_range_flag = 0. */
function spsFullRange(model: SpsModel): boolean {
  return model.vui?.signal?.fullRange ?? false;
}

const ue = (max: number) => fc.integer({ max, min: 0 });
const se = (max: number) => fc.integer({ max, min: -max });

// Long zero runs (an unspecified 0:0 sample aspect ratio, large picture order offsets) put
// 00 00 0x byte runs before the range flag, so emulation prevention bytes must be skipped.
const sarArb = fc.oneof(fc.constant(0), fc.integer({ max: 3, min: 0 }), fc.integer({ max: 65_535, min: 0 }));
const aspectRatioArb = fc.record({ idc: fc.oneof(fc.constant(255), fc.integer({ max: 254, min: 0 })), sar: fc.tuple(sarArb, sarArb) });
const wideSe = fc.oneof(se(5_000), fc.integer({ max: 2 ** 22, min: 2 ** 16 }), fc.integer({ max: -(2 ** 16), min: -(2 ** 22) }));

const scalingListArb: fc.Arbitrary<ScalingList> = fc.array(fc.oneof({ arbitrary: se(127), weight: 12 }, { arbitrary: fc.constant('end' as const), weight: 1 }), { maxLength: 64, minLength: 1 });

const spsArb = (range: 'full' | 'limited'): fc.Arbitrary<SpsModel> => fc.record({
  constraintFlags: fc.integer({ max: 255, min: 0 }),
  cropping: fc.option(fc.tuple(ue(64), ue(64), ue(64), ue(64))),
  direct8x8: fc.boolean(),
  frameMbsOnly: fc.boolean(),
  gapsAllowed: fc.boolean(),
  heightInMapUnits: ue(300),
  level: fc.integer({ max: 255, min: 0 }),
  log2MaxFrameNum: ue(12),
  maxRefFrames: ue(16),
  mbAdaptive: fc.boolean(),
  nalRefIdc: fc.integer({ max: 3, min: 0 }),
  pictureOrder: fc.oneof(
    fc.record({ log2MaxLsb: ue(12), type: fc.constant(0 as const) }),
    fc.record({ cycle: fc.array(wideSe, { maxLength: 5 }), deltaAlwaysZero: fc.boolean(), nonRef: wideSe, topBottom: wideSe, type: fc.constant(1 as const) }),
    fc.record({ type: fc.constant(2 as const) }),
  ),
  profileAndExtension: fc.oneof(
    fc.record({ extended: fc.constant(null), profile: fc.constantFrom(66, 77, 88) }),
    fc.record({
      extended: fc.record({
        bitDepthChroma: ue(6),
        bitDepthLuma: ue(6),
        chromaFormat: ue(3),
        qpprimeBypass: fc.boolean(),
        scalingLists: fc.option(fc.array(fc.option(scalingListArb, { freq: 3 }), { maxLength: 12, minLength: 1 }), { freq: 2 }),
        separateColourPlane: fc.boolean(),
      }),
      profile: fc.constantFrom(...EXTENDED_PROFILES),
    }),
  ),
  spsId: ue(31),
  tailBits: fc.array(fc.integer({ max: 1, min: 0 }), { maxLength: 40 }),
  vui: range === 'full'
    ? fc.record({
        aspectRatio: fc.option(aspectRatioArb),
        overscan: fc.option(fc.boolean()),
        signal: fc.record({ colourDescription: fc.option(fc.tuple(ue(255), ue(255), ue(255))), format: ue(7), fullRange: fc.constant(true) }),
      })
    : fc.option(fc.record({
        aspectRatio: fc.option(aspectRatioArb),
        overscan: fc.option(fc.boolean()),
        signal: fc.option(fc.record({ colourDescription: fc.option(fc.tuple(ue(255), ue(255), ue(255))), format: ue(7), fullRange: fc.constant(false) })),
      })),
  widthInMbs: ue(300),
}).map(({ profileAndExtension, ...rest }) => ({ ...rest, ...profileAndExtension }));

const ppsArb = fc.tuple(fc.integer({ max: 3, min: 0 }), fc.uint8Array({ maxLength: 6, minLength: 1 }))
  .map(([refIdc, payload]) => Uint8Array.from([(refIdc << 5) | 8, ...payload]));

/** AVCDecoderConfigurationRecord (ISO/IEC 14496-15 5.3.3.1) around the given parameter sets. */
function avcc(sps: readonly Uint8Array[], pps: readonly Uint8Array[], trailing: readonly number[] = []): Uint8Array {
  const first = sps[0] ?? Uint8Array.of(0x67, 66, 0, 30);
  return Uint8Array.from([
    1, first[1]!, first[2]!, first[3]!, 0xff, 0xe0 | sps.length,
    ...sps.flatMap((nal) => [nal.length >> 8, nal.length & 255, ...nal]),
    pps.length,
    ...pps.flatMap((nal) => [nal.length >> 8, nal.length & 255, ...nal]),
    ...trailing,
  ]);
}

type DescriptionForm = 'array-buffer' | 'data-view' | 'offset-view' | 'uint8';

function describeAs(bytes: Uint8Array, form: DescriptionForm, padding: number): AllowSharedBufferSource {
  if (form === 'uint8') return bytes;
  if (form === 'array-buffer') return bytes.slice().buffer;
  const host = new Uint8Array(bytes.length + padding * 2).fill(0xa5);
  host.set(bytes, padding);
  return form === 'data-view' ? new DataView(host.buffer, padding, bytes.length) : host.subarray(padding, padding + bytes.length);
}

const colorSpaceArb = fc.option(fc.record({
  fullRange: fc.boolean(),
  matrix: fc.constantFrom('bt709', 'bt470bg', 'smpte170m', 'rgb'),
  primaries: fc.constantFrom('bt709', 'bt470bg', 'smpte170m'),
  transfer: fc.constantFrom('bt709', 'iec61966-2-1', 'smpte170m'),
}, { requiredKeys: [] }), { nil: undefined });

const metadataArb = fc.record({
  codec: fc.constantFrom('avc1.64000d', 'avc1.42001e', 'AVC3.640028', 'avc3.4d401f'),
  colorSpace: colorSpaceArb,
  form: fc.constantFrom<DescriptionForm>('array-buffer', 'data-view', 'offset-view', 'uint8'),
  padding: fc.integer({ max: 9, min: 1 }),
});

/** One to three SPS that agree on the range, any number of PPS, and the flag they carry. */
const agreeingAvccArb = fc.boolean()
  .chain((full) => fc.tuple(fc.array(spsArb(full ? 'full' : 'limited'), { maxLength: 3, minLength: 1 }), fc.array(ppsArb, { maxLength: 2 }), fc.uint8Array({ maxLength: 4 })))
  .map(([models, pps, trailing]) => ({ bytes: avcc(models.map(spsNal), pps, [...trailing]), fullRange: spsFullRange(models[0]!) }));

function metadataFor(description: AllowSharedBufferSource, { codec, colorSpace }: { codec: string; colorSpace: VideoColorSpaceInit | undefined }): EncodedVideoChunkMetadata {
  return { decoderConfig: { codec, codedHeight: 180, codedWidth: 320, description, ...(colorSpace ? { colorSpace } : {}) } };
}

describe('bug dbc5ed8-c: MP4 colr range follows the encoded SPS, not the input canvas', () => {
  it('sets colorSpace.fullRange to the SPS video_full_range_flag and changes nothing else', () => {
    fc.assert(fc.property(agreeingAvccArb, metadataArb, ({ bytes, fullRange }, shape) => {
      const description = describeAs(bytes, shape.form, shape.padding);
      const metadata = metadataFor(description, shape);
      const before = structuredClone(metadata);
      reconcileAvcColorRange(metadata);
      expect(metadata).toEqual({ decoderConfig: { ...before.decoderConfig, colorSpace: { ...before.decoderConfig!.colorSpace, fullRange } } });
      expect(metadata.decoderConfig!.description).toBe(description);
    }), { numRuns: 150 });
  });

  it('leaves metadata alone when SPS disagree, the record is truncated, or the codec is not AVC', () => {
    const mixedArb = fc.tuple(spsArb('full'), spsArb('limited'), fc.boolean(), fc.array(ppsArb, { maxLength: 2 }))
      .map(([full, limited, fullFirst, pps]) => avcc(fullFirst ? [spsNal(full), spsNal(limited)] : [spsNal(limited), spsNal(full)], pps));
    const truncatedArb = agreeingAvccArb
      .chain(({ bytes }) => fc.integer({ max: bytes.length - 1, min: 0 }).map((length) => bytes.slice(0, length)))
      // A cut inside the trailing bytes after the last PPS still holds a whole record.
      .filter((bytes) => !isWholeRecord(bytes));
    const otherCodecArb = agreeingAvccArb.map(({ bytes }) => bytes);
    const caseArb = fc.oneof(
      fc.record({ bytes: mixedArb, codec: fc.constant('avc1.64000d') }),
      fc.record({ bytes: truncatedArb, codec: fc.constant('avc1.64000d') }),
      fc.record({ bytes: otherCodecArb, codec: fc.constantFrom('hvc1.1.6.L93.B0', 'vp09.00.10.08', 'av01.0.04M.08', 'avc1') }),
    );
    fc.assert(fc.property(caseArb, metadataArb, ({ bytes, codec }, shape) => {
      const metadata = metadataFor(describeAs(bytes, shape.form, shape.padding), { ...shape, codec });
      const before = structuredClone(metadata);
      reconcileAvcColorRange(metadata);
      expect(metadata).toEqual(before);
    }), { numRuns: 150 });
  });

  it('the MP4 muxer receives the reconciled range for every encoded packet', async () => {
    await fc.assert(fc.asyncProperty(agreeingAvccArb, metadataArb, fc.integer({ max: 4, min: 1 }), async ({ bytes, fullRange }, shape, frames) => {
      encoder.emitted = metadataFor(bytes, shape);
      encoder.muxed.length = 0;
      await encodeCanvasMp4({ canvas: { height: 180, width: 320 } as HTMLCanvasElement, durationMs: frames * 100, fps: 10, renderFrame: () => undefined });
      expect(encoder.muxed.length).toBeGreaterThanOrEqual(2);
      for (const muxed of encoder.muxed) expect(muxed!.decoderConfig!.colorSpace!.fullRange).toBe(fullRange);
    }), { numRuns: 40 });
  });
});

/** Whether a prefix still parses as a complete record: header, every SPS and every PPS present. */
function isWholeRecord(bytes: Uint8Array): boolean {
  let cursor = 6;
  for (let index = 0; index < (bytes[5]! & 31); index += 1) {
    if (cursor + 2 > bytes.length) return false;
    cursor += 2 + bytes[cursor]! * 256 + bytes[cursor + 1]!;
    if (cursor > bytes.length) return false;
  }
  if (cursor >= bytes.length) return false;
  const count = bytes[cursor++]!;
  for (let index = 0; index < count; index += 1) {
    if (cursor + 2 > bytes.length) return false;
    cursor += 2 + bytes[cursor]! * 256 + bytes[cursor + 1]!;
    if (cursor > bytes.length) return false;
  }
  return true;
}
