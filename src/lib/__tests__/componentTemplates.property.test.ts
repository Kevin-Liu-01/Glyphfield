import { describe, expect, it } from 'vitest';

import { COMPONENT_PATTERNS, COMPONENT_STATES, componentContent } from '../componentLibrary';
import { isElement, type UiNode } from '../componentMarkup';
import { applyDemoAction, componentTree, EMPTY_DEMO_STATE, type DemoState, type TemplateContext } from '../componentTemplates';
import { brandIdentityArb, brandLineArb, brandLineOrBlankArb } from './arbitraries/brandIdentity';
import { fc } from './property';

const contextArb: fc.Arbitrary<Omit<TemplateContext, 'demo'>> = fc.record({
  content: brandIdentityArb().map(componentContent),
  live: fc.boolean(),
  settings: fc.record({ disabled: fc.boolean(), label: fc.oneof(fc.constant('Get started'), brandLineArb(3)), supportingCopy: brandLineOrBlankArb(12) }),
  state: fc.constantFrom(...COMPONENT_STATES.map(({ id }) => id)),
  uid: fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/),
});

/** Every data-action hook in a live tree. */
function demoActions(node: UiNode, into: string[] = []): string[] {
  if (!isElement(node)) return into;
  const value = node.attrs?.['data-action'];
  if (typeof value === 'string') into.push(value);
  for (const child of node.children ?? []) demoActions(child, into);
  return into;
}

/** A demo state reached by clicking the live demo's own controls, in the order `clicks` picks them. */
function clickThrough(pattern: (typeof COMPONENT_PATTERNS)[number]['id'], context: Omit<TemplateContext, 'demo'>, clicks: readonly number[]): DemoState {
  let demo = EMPTY_DEMO_STATE;
  for (const click of clicks) {
    const actions = demoActions(componentTree(pattern, { ...context, demo, live: true }));
    if (actions.length) demo = applyDemoAction(demo, actions[click % actions.length]!);
  }
  return demo;
}

/** Every class name in a tree. */
function classNames(node: UiNode, into: string[] = []): string[] {
  if (!isElement(node)) return into;
  into.push(...(node.className?.split(/\s+/).filter(Boolean) ?? []));
  for (const child of node.children ?? []) classNames(child, into);
  return into;
}

describe('bug 8d96e6e-a: generated components lead with the heading, never an eyebrow', () => {
  it('builds no gf-eyebrow element for any pattern, state or content', () => {
    fc.assert(
      fc.property(contextArb, fc.array(fc.nat(), { maxLength: 4 }), (context, clicks) => {
        for (const { id } of COMPONENT_PATTERNS) {
          const demo = clickThrough(id, context, clicks);
          expect(classNames(componentTree(id, { ...context, demo })), id).not.toContain('gf-eyebrow');
        }
      }),
    );
  });
});
