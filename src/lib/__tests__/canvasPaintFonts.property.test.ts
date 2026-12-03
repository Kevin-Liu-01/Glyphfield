import { describe, expect, it } from 'vitest';

import { pinOpticalSizeAxis } from '../canvasPaintFonts';
import { fc } from './property';

const OPSZ = 'opsz';
const SFNT_VERSIONS = [0x00010000, 0x4f54544f, 0x74727565] as const;

type Axis = { defaultValue: number; extra: number[]; flags: number; max: number; min: number; nameId: number; tag: string };
type Instance = { coordinates: number[]; extra: number[]; flags: number; postScriptNameId: number | null; subfamilyNameId: number };
type Fvar = { axes: Axis[]; axisExtra: number; headerPad: number; instanceExtra: number; instances: Instance[]; postScriptNames: boolean };
type FontSpec = { fvar: Fvar; fvarSlot: number; others: Array<{ bytes: number[]; tag: string }>; version: number };

/** Where pinOpticalSizeAxis may write: opsz min/max, opsz instance coordinates, and the fvar checksum. */
type Layout = { allowed: Set<number>; checksumAt: number; fvarLength: number; fvarOffset: number; opszAxes: number[] };

const fixedArb = fc.integer({ max: 1_000 * 65_536, min: -1_000 * 65_536 });
const tagArb = (withOpsz: boolean) => (withOpsz ? fc.constantFrom('opsz', 'wght', 'wdth', 'slnt', 'ital', 'GRAD') : fc.constantFrom('wght', 'wdth', 'slnt', 'ital', 'GRAD', 'XOPQ'));

const axisArb = (withOpsz: boolean, extra: number): fc.Arbitrary<Axis> => fc.record({
  extra: fc.array(fc.nat({ max: 255 }), { maxLength: extra, minLength: extra }),
  flags: fc.nat({ max: 1 }),
  nameId: fc.integer({ max: 32_767, min: 256 }),
  tag: tagArb(withOpsz),
  values: fc.tuple(fixedArb, fixedArb, fixedArb).map((values) => values.sort((a, b) => a - b)),
}).map(({ values: [min, defaultValue, max], ...axis }) => ({ ...axis, defaultValue, max, min }));

function fvarArb(withOpsz: boolean): fc.Arbitrary<Fvar> {
  return fc.record({
    axisCount: fc.integer({ max: 4, min: 1 }),
    axisExtra: fc.constantFrom(0, 0, 4),
    headerPad: fc.constantFrom(0, 0, 4),
    instanceCount: fc.integer({ max: 5, min: 0 }),
    instanceExtra: fc.constantFrom(0, 0, 2),
    postScriptNames: fc.boolean(),
  }).chain(({ axisCount, axisExtra, headerPad, instanceCount, instanceExtra, postScriptNames }) => fc.record({
    axes: fc.array(axisArb(withOpsz, axisExtra), { maxLength: axisCount, minLength: axisCount })
      .filter((axes) => !withOpsz || axes.some(({ tag }) => tag === OPSZ)),
    axisExtra: fc.constant(axisExtra),
    headerPad: fc.constant(headerPad),
    instanceExtra: fc.constant(instanceExtra),
    instances: fc.array(fc.record({
      coordinates: fc.array(fixedArb, { maxLength: axisCount, minLength: axisCount }),
      extra: fc.array(fc.nat({ max: 255 }), { maxLength: instanceExtra, minLength: instanceExtra }),
      flags: fc.constant(0),
      postScriptNameId: postScriptNames ? fc.integer({ max: 32_767, min: 256 }) : fc.constant(null),
      subfamilyNameId: fc.integer({ max: 32_767, min: 2 }),
    }), { maxLength: instanceCount, minLength: instanceCount }),
    postScriptNames: fc.constant(postScriptNames),
  }));
}

function fontArb(withOpsz: boolean): fc.Arbitrary<FontSpec> {
  return fc.record({
    fvar: fvarArb(withOpsz),
    others: fc.array(fc.record({ bytes: fc.array(fc.nat({ max: 255 }), { maxLength: 41 }), tag: fc.constantFrom('head', 'name', 'glyf', 'STAT', 'avar', 'cmap') }), { maxLength: 3 }),
    version: fc.constantFrom(...SFNT_VERSIONS),
  }).chain((font) => fc.record({ fvarSlot: fc.integer({ max: font.others.length, min: 0 }) }).map(({ fvarSlot }) => ({ ...font, fvarSlot })));
}

class Bytes {
  readonly values: number[] = [];
  u8(value: number) { this.values.push(value & 255); }
  u16(value: number) { this.u8(value >>> 8); this.u8(value); }
  u32(value: number) { this.u16(Math.floor((value >>> 0) / 65_536)); this.u16(value >>> 0); }
  tag(value: string) { [...value].forEach((character) => this.u8(character.charCodeAt(0))); }
}

function fvarBytes({ axes, axisExtra, headerPad, instanceExtra, instances, postScriptNames }: Fvar): number[] {
  const out = new Bytes();
  out.u16(1); out.u16(0);
  out.u16(16 + headerPad);
  out.u16(2);
  out.u16(axes.length);
  out.u16(20 + axisExtra);
  out.u16(instances.length);
  out.u16(4 + axes.length * 4 + (postScriptNames ? 2 : 0) + instanceExtra);
  for (let pad = 0; pad < headerPad; pad += 1) out.u8(0);
  for (const axis of axes) {
    out.tag(axis.tag);
    out.u32(axis.min); out.u32(axis.defaultValue); out.u32(axis.max);
    out.u16(axis.flags); out.u16(axis.nameId);
    axis.extra.forEach((byte) => out.u8(byte));
  }
  for (const instance of instances) {
    out.u16(instance.subfamilyNameId); out.u16(instance.flags);
    instance.coordinates.forEach((value) => out.u32(value));
    if (instance.postScriptNameId !== null) out.u16(instance.postScriptNameId);
    instance.extra.forEach((byte) => out.u8(byte));
  }
  return out.values;
}

/** OpenType table checksum: big-endian uint32 sum over the table padded with zeros to 4 bytes. */
function checksum(bytes: Uint8Array, offset: number, length: number): number {
  let sum = 0;
  for (let at = 0; at < length; at += 4) {
    let word = 0;
    for (let byte = 0; byte < 4; byte += 1) word = word * 256 + (at + byte < length ? bytes[offset + at + byte]! : 0);
    sum = (sum + word) >>> 0;
  }
  return sum;
}

function buildFont(spec: FontSpec): { buffer: ArrayBuffer; layout: Layout } {
  const tables = [...spec.others];
  const fvar = fvarBytes(spec.fvar);
  tables.splice(spec.fvarSlot, 0, { bytes: fvar, tag: 'fvar' });
  const directoryEnd = 12 + tables.length * 16;
  let cursor = directoryEnd;
  const placed = tables.map((table) => {
    const offset = cursor;
    cursor += Math.ceil(table.bytes.length / 4) * 4;
    return { ...table, offset };
  });
  const bytes = new Uint8Array(cursor);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, spec.version);
  view.setUint16(4, tables.length);
  placed.forEach((table, index) => {
    bytes.set(table.bytes, table.offset);
    const record = 12 + index * 16;
    [...table.tag].forEach((character, at) => view.setUint8(record + at, character.charCodeAt(0)));
    view.setUint32(record + 4, checksum(bytes, table.offset, table.bytes.length));
    view.setUint32(record + 8, table.offset);
    view.setUint32(record + 12, table.bytes.length);
  });

  const fvarIndex = spec.fvarSlot;
  const fvarOffset = placed[fvarIndex]!.offset;
  const axesOffset = fvarOffset + 16 + spec.fvar.headerPad;
  const axisSize = 20 + spec.fvar.axisExtra;
  const instanceSize = 4 + spec.fvar.axes.length * 4 + (spec.fvar.postScriptNames ? 2 : 0) + spec.fvar.instanceExtra;
  const instancesOffset = axesOffset + spec.fvar.axes.length * axisSize;
  const allowed = new Set<number>();
  const opszAxes = spec.fvar.axes.flatMap((axis, index) => (axis.tag === OPSZ ? [index] : []));
  const span = (start: number) => [0, 1, 2, 3].forEach((byte) => allowed.add(start + byte));
  for (const axis of opszAxes) {
    span(axesOffset + axis * axisSize + 4);
    span(axesOffset + axis * axisSize + 12);
    spec.fvar.instances.forEach((_, instance) => span(instancesOffset + instance * instanceSize + 4 + axis * 4));
  }
  const checksumAt = 12 + fvarIndex * 16 + 4;
  span(checksumAt);
  return { buffer: bytes.buffer, layout: { allowed, checksumAt, fvarLength: fvar.length, fvarOffset, opszAxes } };
}

function readAxes(view: DataView, spec: FontSpec, layout: Layout) {
  const axesOffset = layout.fvarOffset + 16 + spec.fvar.headerPad;
  const axisSize = 20 + spec.fvar.axisExtra;
  const instanceSize = 4 + spec.fvar.axes.length * 4 + (spec.fvar.postScriptNames ? 2 : 0) + spec.fvar.instanceExtra;
  const instancesOffset = axesOffset + spec.fvar.axes.length * axisSize;
  return {
    axes: spec.fvar.axes.map((_, axis) => {
      const at = axesOffset + axis * axisSize;
      return { defaultValue: view.getInt32(at + 8), max: view.getInt32(at + 12), min: view.getInt32(at + 4) };
    }),
    instances: spec.fvar.instances.map((_, instance) => spec.fvar.axes.map((__, axis) => view.getInt32(instancesOffset + instance * instanceSize + 4 + axis * 4))),
  };
}

describe('bug 5049aaa-a: export fonts pin the optical size axis to its default', () => {
  it('returns a same-length copy with opsz min = max = default in the axis and in every named instance, a valid checksum, and nothing else changed', () => {
    fc.assert(fc.property(fontArb(true), (spec) => {
      const { buffer, layout } = buildFont(spec);
      const original = new Uint8Array(buffer.slice(0));
      const result = pinOpticalSizeAxis(buffer);

      expect(new Uint8Array(buffer)).toEqual(original);
      expect(result).not.toBeNull();
      const pinned = new Uint8Array(result!);
      expect(pinned.length).toBe(original.length);
      const view = new DataView(result!);
      const { axes, instances } = readAxes(view, spec, layout);
      spec.fvar.axes.forEach((axis, index) => {
        expect(axes[index]).toEqual(axis.tag === OPSZ
          ? { defaultValue: axis.defaultValue, max: axis.defaultValue, min: axis.defaultValue }
          : { defaultValue: axis.defaultValue, max: axis.max, min: axis.min });
      });
      spec.fvar.instances.forEach((instance, row) => {
        expect(instances[row]).toEqual(instance.coordinates.map((value, axis) => (spec.fvar.axes[axis]!.tag === OPSZ ? spec.fvar.axes[axis]!.defaultValue : value)));
      });
      expect(view.getUint32(layout.checksumAt)).toBe(checksum(pinned, layout.fvarOffset, layout.fvarLength));
      for (let at = 0; at < pinned.length; at += 1) {
        if (!layout.allowed.has(at)) expect(pinned[at], `byte ${at}`).toBe(original[at]);
      }
    }));
  });

  it('returns null for fonts without an opsz axis, other formats and short buffers', () => {
    const otherFormat = fc.tuple(fontArb(true), fc.constantFrom(0x774f4632, 0x774f4646, 0x00020000, 0x74746366, 0))
      .map(([spec, version]) => buildFont({ ...spec, version }).buffer);
    const noOpsz = fontArb(false).map((spec) => buildFont(spec).buffer);
    const noFvar = fontArb(true).map((spec) => {
      const { buffer, layout } = buildFont(spec);
      new DataView(buffer).setUint32(layout.checksumAt - 4, 0x66766171); // 'fvaq'
      return buffer;
    });
    const short = fc.uint8Array({ maxLength: 11 }).map((bytes) => bytes.slice().buffer);
    fc.assert(fc.property(fc.oneof(otherFormat, noOpsz, noFvar, short), (buffer) => {
      const before = new Uint8Array(buffer.slice(0));
      expect(pinOpticalSizeAxis(buffer)).toBeNull();
      expect(new Uint8Array(buffer)).toEqual(before);
    }));
  });
});
