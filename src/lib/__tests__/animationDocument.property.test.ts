import { describe, expect, it } from 'vitest';

import {
  createAnimationCanvasDocument,
  parseAnimationCanvasDocument,
  serializeAnimationCanvasDocument,
  type AnimationDocumentInput,
} from '../animationDocument';
import type { StudioSource } from '../renderFrame';
import { fc } from './property';

/** Characters String.prototype.trim removes, so a frame made of them has no visible name. */
const WHITESPACE = [' ', '\t', '\n', '\r', '\v', '\f', ' ', ' ', ' ', ' ', ' ', '　', '﻿'];

const blankTextArb = fc.array(fc.constantFrom(...WHITESPACE), { maxLength: 4 }).map((characters) => characters.join(''));
const visibleTextArb = fc.string({ maxLength: 10, minLength: 1 }).filter((text) => text.trim() !== '');

const frameArb = fc.oneof(
  { arbitrary: blankTextArb.map((text) => ({ kind: 'text' as const, text })), weight: 3 },
  { arbitrary: visibleTextArb.map((text) => ({ kind: 'text' as const, text })), weight: 2 },
  { arbitrary: visibleTextArb.map((name) => ({ kind: 'image' as const, name })), weight: 1 },
);

function sources(frames: ReadonlyArray<{ kind: 'image'; name: string } | { kind: 'text'; text: string }>): StudioSource[] {
  return frames.map((frame, index) => frame.kind === 'text'
    ? { id: `text-${index}`, kind: 'text', text: frame.text }
    : {
        height: 40,
        id: `image-${index}`,
        image: {} as CanvasImageSource,
        kind: 'image',
        name: frame.name,
        url: 'data:image/png;base64,aGVybw==',
        width: 80,
      });
}

function input(frameSources: StudioSource[]): AnimationDocumentInput {
  const textFrames = frameSources.flatMap((source) => source.kind === 'text' ? [source.text] : []).join('\n');
  return {
    brandId: 'gt',
    createdAt: '2026-09-01T12:00:00.000Z',
    id: 'gt-animation',
    revision: 1,
    sources: frameSources,
    state: {
      backgroundOverrides: {},
      frameSettings: {},
      includeBrandLogo: false,
      mode: 'sequence',
      playbackRate: 1,
      sequenceBackground: { colorA: '#111216', style: 'solid' },
      sequenceOrder: frameSources.map(({ id }) => id),
      settings: { background: '#111216', height: 300, width: 1000 },
      textFrames,
    },
    title: 'Blank frames',
    updatedAt: '2026-09-01T12:00:00.000Z',
  };
}

describe('bug dbc5ed8-b: blank text frames still build and save the animation document', () => {
  it('names blank frames "Frame N" by page position and round-trips their exact text', () => {
    fc.assert(fc.property(fc.array(frameArb, { maxLength: 6, minLength: 1 }), (frames) => {
      const frameSources = sources(frames);
      const animation = input(frameSources);
      const document = createAnimationCanvasDocument(animation);
      expect(document.pageIds).toHaveLength(frameSources.length);
      frameSources.forEach((source, index) => {
        const label = source.kind === 'text' ? source.text : source.name;
        const expected = label.trim() ? label : `Frame ${index + 1}`;
        expect(document.pages[document.pageIds[index]!]!.name).toBe(expected);
        expect(document.elements[source.id]!.name).toBe(expected);
        if (source.kind === 'text') expect(document.elements[source.id]!.content).toBe(source.text);
      });

      const parsed = parseAnimationCanvasDocument(serializeAnimationCanvasDocument(document));
      expect(parsed.state.textFrames).toBe(animation.state.textFrames);
      frameSources.forEach((source) => {
        if (source.kind === 'text') expect(parsed.document.elements[source.id]!.content).toBe(source.text);
      });
    }));
  });
});
