// The completeness gate's wiring (W5-03 review round 1): tests/visual/run.mjs is the only caller that holds a tour to staticProblems and
// coverageProblems, so these tests RUN it, in a real browser, on a tiny stops folder with its own required lists (--required): a required tag
// nobody shows, a removed stop and an ungated stop each exit 1 with the gate's message; a complete tour exits 0; a filtered run skips the
// gate and says so. Deleting the wiring in run.mjs, or forcing the run to count as filtered, fails them.
// node --test tests/visual/lib/run-gate.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { artifactsDir } from '../../site/lib/artifacts.mjs';

const RUN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'run.mjs');
const PAGE = 'data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style="margin:0;background:#fff"><p style="font:16px/20px system-ui">A page with nothing wrong on it.</p>');
const BASE = path.join(artifactsDir(), 'run-gate-test');

/** A stops folder of stub stops, a required file, and a run of run.mjs on them. */
function tour(name, { stops = [{ id: '00-a' }], required = { stops: ['00-a'], tags: [{ tag: 'ground:paper', viewports: ['phone', 'desktop'] }] }, extra = [] } = {}) {
  const root = path.join(BASE, name);
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(path.join(root, 'stops'), { recursive: true });
  for (const s of stops) {
    const body = { id: s.id, owner: 'T', gate: s.gate !== false, ...(s.gate === false ? { mvpFails: [] } : {}), viewports: ['phone', 'desktop'], url: PAGE };
    fs.writeFileSync(path.join(root, 'stops', `${s.id}.mjs`), `export default { ...${JSON.stringify(body)}, async run() {} };\n`);
  }
  fs.writeFileSync(path.join(root, 'required.json'), JSON.stringify(required));
  const r = spawnSync(process.execPath, [RUN, '--stops', path.join(root, 'stops'), '--required', path.join(root, 'required.json'), '--out', path.join(root, 'out'), '--baseline-dir', path.join(root, 'base'), ...extra], { encoding: 'utf8', timeout: 180000, env: process.env });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), root };
}

test('a complete tour passes the gate and writes coverage.json', () => {
  const r = tour('complete');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /TOUR: passed/);
  const cov = JSON.parse(fs.readFileSync(path.join(r.root, 'out', 'coverage.json'), 'utf8'));
  assert.ok(cov.phone.includes('ground:paper') && cov.desktop.includes('ground:paper'), JSON.stringify(cov));
});
test('a required state that no frame shows fails the run, naming the tag and the size', () => {
  const r = tour('missing-tag', { required: { stops: ['00-a'], tags: [{ tag: 'ground:paper', viewports: ['phone', 'desktop'] }, { tag: 'lens:j', viewports: ['phone', 'desktop'] }] } });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /FAIL nothing in the tour shows "lens:j" at phone/);
  assert.match(r.out, /TOUR: FAILED/);
});
test('a removed stop fails the run, naming the stop', () => {
  const r = tour('removed-stop', { required: { stops: ['00-a', '01-b'], tags: [] } });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /FAIL stop 01-b is required but is not in the tour/);
});
test('an ungated stop fails the run, naming the stop', () => {
  const r = tour('ungated', { stops: [{ id: '00-a' }, { id: '01-b', gate: false }], required: { stops: ['00-a', '01-b'], tags: [] } });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /FAIL stop 01-b is not gated/);
});
test('a filtered run (--only) is a debugging run: the gate is skipped and the output says so', () => {
  const r = tour('filtered', { required: { stops: ['00-a'], tags: [{ tag: 'lens:j', viewports: ['phone', 'desktop'] }] }, extra: ['--only', '00-a'] });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /filtered run \(--only\), completeness gate skipped/);
});
