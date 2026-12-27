// The tour's pass/fail rule (W1-01, kept honest by W5-03): only a gated frame's layout offender fails the run; a stop that did not run
// fails it whether gated or not; pixels fail only when asked. Pure: node --test tests/visual/lib/tour.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { summarise } from './tour.mjs';

const frame = (o) => ({ stop: 's', viewport: 'phone', name: '', gate: true, layout: { offenders: [], failing: [] }, mvpFails: [], ...o });
const bad = { assertion: 1, name: 'overlap', a: { sel: '#a', box: [0, 0, 1, 1] }, b: { sel: '#b', box: [0, 0, 1, 1] }, detail: 'overlap' };
const off = { offenders: [bad], failing: [1] };

test('a gated frame with an offender fails the run', () => {
  const r = summarise([frame({ layout: off })], false);
  assert.equal(r.ok, false); assert.match(r.problems[0], /1 layout offender/);
});
test('an ungated frame with an offender is reported, not failed', () => {
  assert.equal(summarise([frame({ gate: false, layout: off })], false).ok, true);
});
test('a frame whose stop failed to run fails the run even when ungated', () => {
  const r = summarise([frame({ gate: false, error: 'boom' })], false);
  assert.equal(r.ok, false); assert.match(r.problems[0], /failed to run/);
});
test('a clean gated frame passes', () => assert.equal(summarise([frame({})], false).ok, true));
test('a pixel diff over tolerance fails only with gatePixels', () => {
  const d = frame({ diff: { exceeds: true, changedFraction: 0.5, tolerance: 0.01 } });
  assert.equal(summarise([d], false).ok, true);
  assert.equal(summarise([d], true).ok, false);
});
