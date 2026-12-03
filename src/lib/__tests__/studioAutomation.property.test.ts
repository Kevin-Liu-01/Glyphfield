// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';

import { registerStudioAutomation, studioAutomationForOwner } from '../studioAutomation';
import type { StudioToolId } from '../studioCatalog';
import { fc } from './property';

type StudioHandle = NonNullable<Window['glyphfield']>['studio'];

const disposers: Array<() => void> = [];

function cleanUp() {
  disposers.splice(0).reverse().forEach((dispose) => dispose());
  document.body.replaceChildren();
  delete window.glyphfield;
}

afterEach(cleanUp);

/** Each registration gets its own tool id, so a handle names the registration it belongs to. */
function registrationTool(index: number): StudioToolId {
  return `registration-${index}` as StudioToolId;
}

function register(index: number, owner?: HTMLElement): () => void {
  const dispose = registerStudioAutomation({ getSource: () => `source-${index}`, toolId: registrationTool(index) }, owner);
  disposers.push(dispose);
  return dispose;
}

// ---------------------------------------------------------------------------
// Workspaces: .studio-project-workspace-layer > .studio-workspace-layer > owner
// ---------------------------------------------------------------------------

type Level = 'project' | 'layer' | 'owner';
type OwnerState =
  | 'active'
  | 'decoy-aria-hidden-false' // aria-hidden="false" hides nothing
  | 'decoy-plain-data-active-false' // data-active only counts on workspace layers
  | 'inert'
  | 'hidden'
  | 'aria-hidden'
  | 'project-inactive'
  | 'layer-inactive'
  | 'disconnected';

const ACTIVE_STATES: ReadonlySet<OwnerState> = new Set(['active', 'decoy-aria-hidden-false', 'decoy-plain-data-active-false']);
const ownerStateArb = fc.constantFrom<OwnerState>('active', 'decoy-aria-hidden-false', 'decoy-plain-data-active-false', 'inert', 'hidden', 'aria-hidden', 'project-inactive', 'layer-inactive', 'disconnected');
const levelArb = fc.constantFrom<Level>('project', 'layer', 'owner');

type Workspace = { layer: HTMLElement; level: Level; owner: HTMLElement; project: HTMLElement; state: OwnerState };

function createWorkspace(): Workspace {
  const project = document.createElement('div');
  project.className = 'studio-project-workspace-layer';
  const layer = document.createElement('div');
  layer.className = 'studio-workspace-layer';
  const owner = document.createElement('div');
  layer.append(owner);
  project.append(layer);
  document.body.append(project);
  return { layer, level: 'project', owner, project, state: 'active' };
}

function setState(workspace: Workspace, state: OwnerState, level: Level) {
  const { layer, owner, project } = workspace;
  for (const element of [project, layer, owner]) {
    for (const attribute of ['inert', 'hidden', 'aria-hidden', 'data-active']) element.removeAttribute(attribute);
  }
  if (!project.isConnected) document.body.append(project);
  const target = level === 'project' ? project : level === 'layer' ? layer : owner;
  if (state === 'inert') target.setAttribute('inert', '');
  if (state === 'hidden') target.setAttribute('hidden', '');
  if (state === 'aria-hidden') target.setAttribute('aria-hidden', 'true');
  if (state === 'decoy-aria-hidden-false') target.setAttribute('aria-hidden', 'false');
  if (state === 'decoy-plain-data-active-false') owner.dataset.active = 'false';
  if (state === 'project-inactive') project.dataset.active = 'false';
  if (state === 'layer-inactive') layer.dataset.active = 'false';
  if (state === 'disconnected') project.remove();
  workspace.state = state;
  workspace.level = level;
}

type Action =
  | { type: 'register'; owner: number }
  | { type: 'dispose'; registration: number }
  | { level: Level; owner: number; state: OwnerState; type: 'toggle' };

const OWNER_COUNT = 3;
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.record({ owner: fc.nat(OWNER_COUNT - 1), type: fc.constant('register' as const) }),
  fc.record({ registration: fc.nat(20), type: fc.constant('dispose' as const) }),
  fc.record({ level: levelArb, owner: fc.nat(OWNER_COUNT - 1), state: ownerStateArb, type: fc.constant('toggle' as const) }),
);

describe('bug 07c79dc-i: the global Studio handle is the latest live registration with an active owner', () => {
  it('resolves window.glyphfield.studio by ownership, and stale or disposed handles refuse to act', () => {
    fc.assert(fc.property(fc.array(actionArb, { maxLength: 14, minLength: 1 }), (actions) => {
      cleanUp();
      try {
        const workspaces = Array.from({ length: OWNER_COUNT }, createWorkspace);
        const registrations: Array<{ disposed: boolean; dispose: () => void; handle: StudioHandle; index: number; owner: number }> = [];
        for (const action of actions) {
          if (action.type === 'register') {
            // Capture the new handle while its owner is visible, then put the workspace back as it was.
            const workspace = workspaces[action.owner]!;
            const { level, state } = workspace;
            setState(workspace, 'active', 'project');
            const index = registrations.length;
            const dispose = register(index, workspace.owner);
            const handle = window.glyphfield!.studio;
            expect(handle.activeTool()).toBe(registrationTool(index));
            setState(workspace, state, level);
            registrations.push({ disposed: false, dispose, handle, index, owner: action.owner });
          } else if (action.type === 'dispose') {
            if (registrations.length === 0) continue;
            const registration = registrations[action.registration % registrations.length]!;
            registration.dispose();
            registration.disposed = true;
          } else {
            setState(workspaces[action.owner]!, action.state, action.level);
          }

          const live = registrations.filter(({ disposed }) => !disposed);
          const active = live.filter(({ owner }) => ACTIVE_STATES.has(workspaces[owner]!.state)).at(-1);
          if (live.length === 0) {
            expect(window.glyphfield).toBeUndefined();
          } else if (!active) {
            expect(() => window.glyphfield!.studio).toThrow();
          } else {
            expect(window.glyphfield!.studio.activeTool()).toBe(registrationTool(active.index));
          }

          for (const registration of registrations) {
            const usable = !registration.disposed && ACTIVE_STATES.has(workspaces[registration.owner]!.state);
            if (usable) {
              expect(registration.handle.readSource()).toBe(`source-${registration.index}`);
              expect(() => registration.handle.activate('No such control')).toThrow(RangeError);
            } else {
              expect(() => registration.handle.readSource()).toThrow('no longer active');
              expect(() => registration.handle.activate('No such control')).toThrow('no longer active');
              expect(() => registration.handle.set('No such control', 'value')).toThrow('no longer active');
            }
          }
        }
      } finally {
        cleanUp();
      }
    }));
  });
});

// ---------------------------------------------------------------------------
// 07c79dc-j: control lookup ignores controls with an inactive ancestor
// ---------------------------------------------------------------------------

const LABELS = ['Add text', 'Text size', 'Opacity', 'Export'] as const;
type Wrapper = 'none' | 'inert' | 'hidden' | 'aria-hidden' | 'nested-layer-inactive' | 'decoy-aria-hidden-false' | 'decoy-data-active-false';
const HIDING_WRAPPERS: ReadonlySet<Wrapper> = new Set(['inert', 'hidden', 'aria-hidden', 'nested-layer-inactive']);
type ControlSpec = { disabled: boolean; kind: 'button' | 'input' | 'textarea'; label: (typeof LABELS)[number]; wrapper: Wrapper };
type Inactivity = 'inert' | 'hidden' | 'aria-hidden' | 'project-inactive' | 'layer-inactive' | 'disconnected';

const controlArb: fc.Arbitrary<ControlSpec> = fc.record({
  disabled: fc.oneof({ arbitrary: fc.constant(false), weight: 5 }, { arbitrary: fc.constant(true), weight: 1 }),
  kind: fc.constantFrom('button' as const, 'input' as const, 'textarea' as const),
  label: fc.constantFrom(...LABELS),
  wrapper: fc.oneof(
    { arbitrary: fc.constant<Wrapper>('none'), weight: 4 },
    { arbitrary: fc.constantFrom<Wrapper>('inert', 'hidden', 'aria-hidden', 'nested-layer-inactive', 'decoy-aria-hidden-false', 'decoy-data-active-false'), weight: 3 },
  ),
});
const controlsArb = fc.array(controlArb, { maxLength: 6 });

type ControlScenario = {
  active: ControlSpec[];
  activePosition: number;
  inactive: Array<{ controls: ControlSpec[]; inactivity: Inactivity }>;
  outside: ControlSpec[];
  scoped: boolean;
};

const controlScenarioArb: fc.Arbitrary<ControlScenario> = fc.record({
  active: controlsArb,
  activePosition: fc.nat(3),
  inactive: fc.array(fc.record({
    controls: controlsArb,
    inactivity: fc.constantFrom<Inactivity>('inert', 'hidden', 'aria-hidden', 'project-inactive', 'layer-inactive', 'disconnected'),
  }), { maxLength: 3, minLength: 1 }),
  outside: controlsArb,
  scoped: fc.boolean(),
});

type BuiltControl = { clicks: number; element: HTMLButtonElement | HTMLInputElement | HTMLTextAreaElement; eligible: boolean; spec: ControlSpec };

function appendControl(parent: HTMLElement, spec: ControlSpec, workspaceActive: boolean): BuiltControl {
  let host = parent;
  if (spec.wrapper !== 'none') {
    host = document.createElement('div');
    if (spec.wrapper === 'inert') host.setAttribute('inert', '');
    if (spec.wrapper === 'hidden') host.setAttribute('hidden', '');
    if (spec.wrapper === 'aria-hidden') host.setAttribute('aria-hidden', 'true');
    if (spec.wrapper === 'nested-layer-inactive') { host.className = 'studio-workspace-layer'; host.dataset.active = 'false'; }
    if (spec.wrapper === 'decoy-aria-hidden-false') host.setAttribute('aria-hidden', 'false');
    if (spec.wrapper === 'decoy-data-active-false') host.dataset.active = 'false';
    parent.append(host);
  }
  const element = document.createElement(spec.kind);
  if (element instanceof HTMLButtonElement) element.textContent = spec.label;
  else { element.setAttribute('aria-label', spec.label); element.value = 'initial'; }
  if (spec.disabled) element.setAttribute('disabled', '');
  host.append(element);
  const built: BuiltControl = { clicks: 0, element, eligible: workspaceActive && !spec.disabled && !HIDING_WRAPPERS.has(spec.wrapper), spec };
  element.addEventListener('click', () => { built.clicks += 1; });
  return built;
}

function markInactive(project: HTMLElement, layer: HTMLElement, inactivity: Inactivity) {
  if (inactivity === 'inert') project.setAttribute('inert', '');
  if (inactivity === 'hidden') project.setAttribute('hidden', '');
  if (inactivity === 'aria-hidden') project.setAttribute('aria-hidden', 'true');
  if (inactivity === 'project-inactive') project.dataset.active = 'false';
  if (inactivity === 'layer-inactive') layer.dataset.active = 'false';
}

function buildControlScenario(scenario: ControlScenario) {
  const order: Array<{ active: boolean; controls: ControlSpec[]; inactivity: Inactivity | null }> = scenario.inactive.map((workspace) => ({ active: false, ...workspace }));
  order.splice(Math.min(scenario.activePosition, order.length), 0, { active: true, controls: scenario.active, inactivity: null });
  const all: BuiltControl[] = [];
  let activeLayer: HTMLElement | null = null;
  let activeControls: BuiltControl[] = [];
  for (const { active, controls, inactivity } of order) {
    const project = document.createElement('div');
    project.className = 'studio-project-workspace-layer';
    const layer = document.createElement('div');
    layer.className = 'studio-workspace-layer';
    project.append(layer);
    if (inactivity) markInactive(project, layer, inactivity);
    const built = controls.map((spec) => appendControl(layer, spec, active));
    if (inactivity !== 'disconnected') {
      document.body.append(project);
      all.push(...built);
    }
    if (active) { activeLayer = layer; activeControls = built; }
  }
  // Controls outside every workspace, such as global chrome.
  const outsideHost = document.createElement('div');
  document.body.append(outsideHost);
  const outside = scenario.outside.map((spec) => appendControl(outsideHost, spec, true));
  all.push(...outside);
  return { activeControls, activeLayer: activeLayer!, all };
}

describe('bug 07c79dc-j: controls resolve only inside active workspaces', () => {
  it('lists, activates and sets only controls without an inactive ancestor, in the handle\'s own workspace', () => {
    fc.assert(fc.property(controlScenarioArb, (scenario) => {
      cleanUp();
      try {
        const { activeControls, activeLayer, all } = buildControlScenario(scenario);
        register(0, scenario.scoped ? activeLayer : undefined);
        const studio = window.glyphfield!.studio;
        const candidates = scenario.scoped ? activeControls : all;
        const eligible = candidates.filter(({ eligible }) => eligible);

        expect(studio.controls().map(({ label }) => label)).toEqual(eligible.map(({ spec }) => spec.label));

        for (const label of LABELS) {
          const target = eligible.find(({ spec }) => spec.label === label);
          const clicksBefore = all.map(({ clicks }) => clicks);
          if (!target) {
            expect(() => studio.activate(label)).toThrow(RangeError);
            expect(all.map(({ clicks }) => clicks)).toEqual(clicksBefore);
            continue;
          }
          studio.activate(label);
          expect(all.map(({ clicks }, index) => clicks - clicksBefore[index]!)).toEqual(all.map((control) => (control === target ? 1 : 0)));

          if (target.element instanceof HTMLButtonElement) continue;
          const valuesBefore = all.map(({ element }) => element instanceof HTMLButtonElement ? null : element.value);
          studio.set(label, `set ${label}`);
          expect(all.map(({ element }) => element instanceof HTMLButtonElement ? null : element.value))
            .toEqual(all.map((control, index) => (control === target ? `set ${label}` : valuesBefore[index])));
        }
      } finally {
        cleanUp();
      }
    }), { numRuns: 60 });
  });
});

// ---------------------------------------------------------------------------
// 07c79dc-k: drawers delegate to their own workspace's registration
// ---------------------------------------------------------------------------

type ScopeKind = 'layer' | 'layer-with-shell' | 'shell';
type ScopeSpec = { connected: boolean; hiddenBy: 'none' | 'inert' | 'hidden' | 'inactive'; kind: ScopeKind; members: number[] };

const scopeArb: fc.Arbitrary<ScopeSpec> = fc.record({
  connected: fc.oneof({ arbitrary: fc.constant(true), weight: 4 }, { arbitrary: fc.constant(false), weight: 1 }),
  hiddenBy: fc.constantFrom('none' as const, 'inert' as const, 'hidden' as const, 'inactive' as const),
  kind: fc.constantFrom<ScopeKind>('layer', 'layer-with-shell', 'shell'),
  // Each member sits this many wrapper divs below the scope's content root.
  members: fc.array(fc.nat(2), { maxLength: 3, minLength: 1 }),
});

const ownerScenarioArb = fc.record({
  loose: fc.nat(2),
  scopes: fc.array(scopeArb, { maxLength: 4, minLength: 1 }),
}).chain((layout) => {
  const elementCount = layout.loose + layout.scopes.reduce((total, scope) => total + scope.members.length + (scope.kind === 'layer-with-shell' ? 2 : 1), 0);
  return fc.record({
    layout: fc.constant(layout),
    registrations: fc.array(fc.record({ disposed: fc.boolean(), owner: fc.nat(elementCount - 1) }), { maxLength: 8 }),
  });
});

type ScopedElement = { element: HTMLElement; scope: HTMLElement };

function buildScopes(layout: { loose: number; scopes: ScopeSpec[] }): ScopedElement[] {
  const elements: ScopedElement[] = [];
  for (const spec of layout.scopes) {
    const root = document.createElement('div');
    root.className = spec.kind === 'shell' ? 'tool-shell' : 'studio-workspace-layer';
    if (spec.hiddenBy === 'inert') root.setAttribute('inert', '');
    if (spec.hiddenBy === 'hidden') root.setAttribute('hidden', '');
    if (spec.hiddenBy === 'inactive') root.dataset.active = 'false';
    elements.push({ element: root, scope: root });
    let content = root;
    if (spec.kind === 'layer-with-shell') {
      // A ToolShell inside a workspace layer: the layer, not the shell, is the scope.
      const shell = document.createElement('div');
      shell.className = 'tool-shell';
      root.append(shell);
      elements.push({ element: shell, scope: root });
      content = shell;
    }
    for (const depth of spec.members) {
      let parent = content;
      for (let level = 0; level < depth; level += 1) {
        const wrapper = document.createElement('div');
        parent.append(wrapper);
        parent = wrapper;
      }
      const member = document.createElement('textarea');
      parent.append(member);
      elements.push({ element: member, scope: root });
    }
    if (spec.connected) document.body.append(root);
  }
  for (let index = 0; index < layout.loose; index += 1) {
    // Outside every workspace and shell, an element is its own scope.
    const loose = document.createElement('div');
    document.body.append(loose);
    elements.push({ element: loose, scope: loose });
  }
  return elements;
}

describe('bug 07c79dc-k: drawer delegation stays inside its own workspace', () => {
  it('finds the latest connected registration whose owner shares the element\'s workspace, never another one', () => {
    fc.assert(fc.property(ownerScenarioArb, ({ layout, registrations }) => {
      cleanUp();
      try {
        const elements = buildScopes(layout);
        const live: Array<{ index: number; owner: ScopedElement }> = [];
        registrations.forEach(({ disposed, owner }, index) => {
          const dispose = register(index, elements[owner]!.element);
          if (disposed) dispose();
          else live.push({ index, owner: elements[owner]! });
        });

        expect(studioAutomationForOwner(null)).toBeUndefined();
        for (const { element, scope } of elements) {
          const expected = live.filter(({ owner }) => owner.element.isConnected && owner.scope === scope).at(-1);
          expect(studioAutomationForOwner(element)?.activeTool()).toBe(expected ? registrationTool(expected.index) : undefined);
        }
      } finally {
        cleanUp();
      }
    }));
  });
});
