// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import StudioConfirmDialog from '@/components/StudioConfirmDialog';
import { fc } from '@/lib/__tests__/property';

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Accessible name of a button: aria-label wins, else its text. */
function accessibleName(button: HTMLButtonElement): string {
  return normalize(button.getAttribute('aria-label') ?? button.textContent ?? '');
}

function exposedToAssistiveTech(element: Element): boolean {
  return element.closest('[aria-hidden="true"], [hidden], [inert]') === null;
}

const labelArb = fc.oneof(
  fc.constantFrom('Cancel', 'Keep project', 'Delete project', 'Discard', 'Delete Acme?', 'Удалить', 'キャンセル'),
  fc.string({ maxLength: 24, minLength: 1, unit: 'grapheme' }),
).filter((label) => normalize(label) !== '');

const labelsArb = fc.record({ cancelLabel: labelArb, confirmLabel: labelArb, title: labelArb })
  // Two buttons that read the same are a caller's mistake, not this dialog's.
  .filter(({ cancelLabel, confirmLabel }) => normalize(cancelLabel) !== normalize(confirmLabel));

describe('bug 128effc: the confirmation dialog announces one Cancel button', () => {
  it('exposes exactly one button named like Cancel, and keeps the backdrop out of the accessibility tree and tab order', async () => {
    await fc.assert(fc.asyncProperty(labelsArb, async ({ cancelLabel, confirmLabel, title }) => {
      const container = document.createElement('div');
      document.body.append(container);
      const root = createRoot(container);
      try {
        await act(async () => root.render(
          <StudioConfirmDialog
            cancelLabel={cancelLabel}
            confirmLabel={confirmLabel}
            description='The project is removed from this browser.'
            onCancel={() => undefined}
            onConfirm={() => undefined}
            title={title}
          />
        ));
        const buttons = [...container.querySelectorAll('button')];
        const exposed = buttons.filter(exposedToAssistiveTech);
        expect(exposed.filter((button) => accessibleName(button) === normalize(cancelLabel))).toHaveLength(1);
        expect(exposed.filter((button) => accessibleName(button) === normalize(confirmLabel))).toHaveLength(1);

        const backdrop = container.querySelector<HTMLButtonElement>('.studio-modal-backdrop')!;
        expect(backdrop.getAttribute('aria-hidden')).toBe('true');
        expect(backdrop.tabIndex).toBe(-1);
      } finally {
        await act(async () => root.unmount());
        container.remove();
      }
    }), { numRuns: 25 });
  });
});
