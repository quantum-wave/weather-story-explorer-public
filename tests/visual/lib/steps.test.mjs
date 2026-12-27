// mustBeVisible waits for a state that arrives late and still fails a state that never arrives. A fake page answers eval() the way
// the real one does for the visibility expression: false until `at` ms have passed, then true (never, when at is Infinity).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mustBeVisible } from './steps.mjs';

const fakePage = (at) => { const t0 = Date.now(); let calls = 0; return { calls: () => calls, eval: async () => { calls++; return Date.now() - t0 >= at; } }; };

test('a state that is already there passes on the first read', async () => {
  const p = fakePage(0);
  await mustBeVisible(p, '.x', 'x');
  assert.equal(p.calls(), 1);
});

test('a state that arrives after the stop asked for it (the place matches, after the gazetteer loads) passes', async () => {
  const p = fakePage(600);
  await mustBeVisible(p, '.pn-suggest [role=option]', 'the Tahoe choices', { timeout: 3000 });
  assert.ok(p.calls() > 1, 'it read the page more than once');
});

test('a state that never arrives fails, naming it, once the wait is over', async () => {
  const p = fakePage(Infinity);
  const t0 = Date.now();
  await assert.rejects(mustBeVisible(p, '.pn-suggest [role=option]', 'the Tahoe choices', { timeout: 300 }), /expected the Tahoe choices to be on screen/);
  assert.ok(Date.now() - t0 >= 300, 'it waited the whole timeout before failing');
});

test('a state that arrives only after the wait is over still fails', async () => {
  await assert.rejects(mustBeVisible(fakePage(1500), '.x', 'x', { timeout: 300 }), /expected x to be on screen/);
});
