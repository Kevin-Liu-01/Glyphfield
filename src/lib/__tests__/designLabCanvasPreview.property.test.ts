// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';

import { previewSelectedTextStyle, selectedCanvasLayerElement } from '../designLabCanvasPreview';
import { fc } from './property';

/** How a retained workspace (and its stage) is hidden, if at all. */
type Ownership =
  | 'active'
  | 'active-marked' // data-active="true" on the project layer
  | 'project-inactive' // .studio-project-workspace-layer[data-active="false"]
  | 'project-inert'
  | 'project-hidden'
  | 'stage-wrapper-inert'
  | 'stage-wrapper-hidden'
  | 'disconnected';

const INACTIVE: ReadonlySet<Ownership> = new Set(['project-inactive', 'project-inert', 'project-hidden', 'stage-wrapper-inert', 'stage-wrapper-hidden', 'disconnected']);

type LayerSpec = { hasText: boolean; pressed: boolean };
type WorkspaceSpec = { layers: LayerSpec[]; ownership: Ownership };

const workspaceArb: fc.Arbitrary<WorkspaceSpec> = fc.record({
  layers: fc.array(fc.record({ hasText: fc.boolean(), pressed: fc.boolean() }), { maxLength: 4 }),
  ownership: fc.constantFrom<Ownership>('active', 'active-marked', 'project-inactive', 'project-inert', 'project-hidden', 'stage-wrapper-inert', 'stage-wrapper-hidden', 'disconnected'),
});

const scenarioArb = fc.array(workspaceArb, { maxLength: 4, minLength: 1 }).chain((workspaces) => fc.record({
  count: fc.oneof({ arbitrary: fc.constant(1), weight: 4 }, { arbitrary: fc.constantFrom(0, 2, 3), weight: 1 }),
  owner: fc.integer({ max: workspaces.length - 1, min: 0 }),
  workspaces: fc.constant(workspaces),
}));

type BuiltWorkspace = { layers: HTMLElement[]; stage: HTMLElement; texts: Array<HTMLElement | null> };

function build({ layers, ownership }: WorkspaceSpec): BuiltWorkspace {
  const project = document.createElement('section');
  project.className = 'studio-project-workspace-layer';
  if (ownership === 'active-marked') project.dataset.active = 'true';
  if (ownership === 'project-inactive') project.dataset.active = 'false';
  if (ownership === 'project-inert') project.setAttribute('inert', '');
  if (ownership === 'project-hidden') project.setAttribute('hidden', '');
  const wrapper = document.createElement('div');
  if (ownership === 'stage-wrapper-inert') wrapper.setAttribute('inert', '');
  if (ownership === 'stage-wrapper-hidden') wrapper.setAttribute('hidden', '');
  const stage = document.createElement('div');
  stage.className = 'shader-lab-v2-stage';
  const built = layers.map(({ hasText, pressed }) => {
    const layer = document.createElement('div');
    layer.className = 'editable-canvas-layer';
    layer.setAttribute('aria-pressed', String(pressed));
    let text: HTMLElement | null = null;
    if (hasText) {
      text = document.createElement('span');
      text.className = 'shader-lab-v2-layer-text';
      text.style.fontSize = '20px';
      layer.append(text);
    }
    stage.append(layer);
    return { layer, text };
  });
  wrapper.append(stage);
  project.append(wrapper);
  if (ownership !== 'disconnected') document.body.append(project);
  return { layers: built.map(({ layer }) => layer), stage, texts: built.map(({ text }) => text) };
}

afterEach(() => document.body.replaceChildren());

describe('bug 07c79dc-h: inspector previews touch only the selected layer of their own active stage', () => {
  it('resolves the pressed layer inside the given active stage, and previews restyle only that layer', () => {
    fc.assert(fc.property(scenarioArb, ({ count, owner, workspaces }) => {
      document.body.replaceChildren();
      const built = workspaces.map(build);
      const { stage } = built[owner]!;
      const spec = workspaces[owner]!;
      const pressedIndex = spec.layers.findIndex(({ pressed }) => pressed);
      const expected = count !== 1 || INACTIVE.has(spec.ownership) || pressedIndex < 0
        ? null
        : built[owner]!.layers[pressedIndex]!;

      expect(selectedCanvasLayerElement(stage, count)).toBe(expected);

      previewSelectedTextStyle(stage, count, 'fontSize', '77px');
      const changed = built.flatMap(({ texts }) => texts).filter((text) => text !== null && text.style.fontSize !== '20px');
      const expectedText = expected ? built[owner]!.texts[pressedIndex] : null;
      expect(changed).toEqual(expectedText ? [expectedText] : []);
      if (expectedText) expect(expectedText.style.fontSize).toBe('77px');
    }));
  });

  it('resolves and restyles nothing before the stage ref attaches', () => {
    fc.assert(fc.property(scenarioArb, ({ count, workspaces }) => {
      document.body.replaceChildren();
      const built = workspaces.map(build);
      expect(selectedCanvasLayerElement(null, count)).toBeNull();
      previewSelectedTextStyle(null, count, 'fontSize', '77px');
      expect(built.flatMap(({ texts }) => texts).every((text) => text === null || text.style.fontSize === '20px')).toBe(true);
    }));
  });
});
