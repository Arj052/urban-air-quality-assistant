// Shared jsdom helpers for client tests.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildReport } from '../../src/domain/report.ts';
import { ASTHMATIC_RUNNER, makeSnapshot } from '../fixtures.ts';

// Vitest runs from the project root; jsdom's import.meta.url is not a file: URL.
const html = readFileSync(resolve(process.cwd(), 'public/index.html'), 'utf8');

/** Replaces the jsdom document with a fresh copy of the real index.html (scripts do not run). */
export function loadPage() {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.replaceChild(document.adoptNode(parsed.documentElement), document.documentElement);
  return document;
}

/** A report exactly as the API would serialise it. */
export function sampleReport(snapshot = makeSnapshot(), profile = ASTHMATIC_RUNNER) {
  return JSON.parse(JSON.stringify(buildReport(snapshot, profile)));
}
