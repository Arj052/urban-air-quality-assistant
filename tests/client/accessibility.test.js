// @vitest-environment jsdom
import axe from 'axe-core';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderReport } from '../../public/js/render.js';
import { loadPage, sampleReport } from './dom.js';

/** Runs axe-core with WCAG 2.2 A/AA rules. Colour contrast needs a real layout engine, so it is checked manually. */
async function audit() {
  const results = await axe.run(document, {
    runOnly: {
      type: 'tag',
      values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
    },
    rules: { 'color-contrast': { enabled: false } },
  });
  return results.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
}

beforeEach(() => {
  loadPage();
});

describe('accessibility', () => {
  it('has no axe violations on the empty page', async () => {
    expect(await audit()).toEqual([]);
  });

  it('has no axe violations once a report is rendered', async () => {
    renderReport(document, sampleReport(), 'Delhi, India');
    expect(await audit()).toEqual([]);
  });

  it('has the structural landmarks and labels assistive tech relies on', () => {
    expect(document.documentElement.lang).toBe('en');
    expect(document.querySelector('a.skip-link')?.getAttribute('href')).toBe('#main');
    expect(document.querySelector('main#main')).not.toBeNull();
    expect(document.querySelector('[role="search"]')).not.toBeNull();
    expect(document.getElementById('status')?.getAttribute('role')).toBe('status');
    expect(document.getElementById('chat-status')?.getAttribute('aria-live')).toBe('polite');
    for (const control of document.querySelectorAll('input, select, textarea')) {
      const labelled =
        control.labels?.length > 0 ||
        control.hasAttribute('aria-label') ||
        control.closest('label');
      expect(labelled, `${control.outerHTML} needs a label`).toBeTruthy();
    }
  });
});
