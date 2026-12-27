// The completeness gate's own known-positives (W5-03): an ungated stop, a removed stop and an uncovered state each fail it; a complete,
// gated tour passes. Pure functions of data: node --test tests/visual/lib/coverage.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { staticProblems, coverageProblems, observed, completenessPlan, applyCompleteness, REQUIRED_TAGS, REQUIRED_STOPS } from './coverage.mjs';

const stop = (id, o = {}) => ({ id, owner: 'T', gate: true, viewports: ['phone', 'desktop'], ...o });
const need = [{ tag: 'view:np', viewports: ['phone', 'desktop'] }, { tag: 'sheet:half', viewports: ['phone'] }];
const fr = (viewport, tags, o = {}) => ({ gate: true, viewport, tags, ...o });

test('a gated tour with every required stop passes', () => {
  assert.deepEqual(staticProblems([stop('a'), stop('b')], ['a', 'b']), []);
});
test('an ungated stop fails the gate and names the stop', () => {
  const p = staticProblems([stop('a'), stop('b', { gate: false })], ['a', 'b']);
  assert.equal(p.length, 1); assert.match(p[0], /stop b is not gated/);
});
test('a removed stop fails the gate and names the stop', () => {
  const p = staticProblems([stop('a')], ['a', 'b']);
  assert.equal(p.length, 1); assert.match(p[0], /stop b is required but is not in the tour/);
});
test('a stop that is not in the required list fails, so it cannot be dropped later without a trace', () => {
  assert.match(staticProblems([stop('a'), stop('c')], ['a']).join(), /stop c is not in REQUIRED_STOPS/);
});
test('a stop that does not run at both sizes fails unless it says why', () => {
  assert.match(staticProblems([stop('a', { viewports: ['phone'] })], ['a']).join(), /does not run at desktop/);
  assert.deepEqual(staticProblems([stop('a', { viewports: ['desktop'], viewportReason: 'the docked panel has no phone layout' })], ['a']), []);
  assert.match(staticProblems([stop('a', { viewports: ['desktop'], viewportReason: '  ' })], ['a']).join(), /does not run at phone/);
});
test('every required state seen where it is asked for passes', () => {
  assert.deepEqual(coverageProblems([fr('phone', ['view:np', 'sheet:half']), fr('desktop', ['view:np'])], need), []);
});
test('a state missing at one size fails and names the tag and the size', () => {
  assert.match(coverageProblems([fr('phone', ['view:np', 'sheet:half'])], need).join(), /"view:np" at desktop/);
});
test('a state seen only at a size where it is not asked for does not count', () => {
  assert.match(coverageProblems([fr('phone', ['view:np']), fr('desktop', ['view:np', 'sheet:half'])], need).join(), /"sheet:half" at phone/);
});
test('an ungated frame or a frame that errored does not count as coverage', () => {
  const p = coverageProblems([fr('phone', ['view:np', 'sheet:half']), fr('desktop', ['view:np'], { gate: false })], need);
  assert.equal(p.length, 1);
  assert.equal(coverageProblems([fr('phone', ['view:np', 'sheet:half']), fr('desktop', ['view:np'], { error: 'x' })], need).length, 1);
  assert.deepEqual([...observed([fr('phone', ['a'], { error: 'x' })]).phone], []);
});
test('the required list asks for both themes, both grounds, every view and every lens at both sizes', () => {
  for (const t of ['theme:dark', 'theme:light', 'ground:paper', 'ground:night', 'look:dark+night', 'look:dark+paper', 'view:np', 'view:nh', 'view:gl', 'view:wm', 'lens:z', 'lens:j', 'lens:s', 'lens:a', 'lens:r', 'lens:c']) {
    for (const v of ['phone', 'desktop']) assert.ok(REQUIRED_TAGS.some((r) => r.tag === t && r.viewports.includes(v)), `${t} at ${v}`);
  }
});
test('the required list asks for every card state of DESIGN-SPEC 3.2, the trip states, loading and error states', () => {
  const tags = new Set(REQUIRED_TAGS.map((r) => r.tag));
  for (const t of ['card:loading', 'card:failed', 'card:live', 'card:recorded', 'card:short-dataset', 'card:stale', 'card:very-stale', 'card:end-cell', 'card:no-clear-signal', 'card:rain-missing', 'trip:detail', 'trip:too-far', 'trip:over', 'status:error', 'status:loading', 'toast:shown']) assert.ok(tags.has(t), t);
});
test('REQUIRED_STOPS has no duplicates', () => assert.equal(new Set(REQUIRED_STOPS).size, REQUIRED_STOPS.length));

test('a run that covers the whole tour is held to the gate against the real lists', () => {
  const p = completenessPlan({});
  assert.equal(p.full, true); assert.equal(p.stops, REQUIRED_STOPS); assert.equal(p.tags, REQUIRED_TAGS);
});
test('a filtered run (--only, --viewports) or another stops folder without its own lists is a debugging run, not held to the gate', () => {
  assert.deepEqual([completenessPlan({ only: ['a'] }).full, completenessPlan({ viewports: ['phone'] }).full, completenessPlan({ stopsDir: '/x' }).full], [false, false, false]);
  assert.equal(completenessPlan({ only: [] }).full, true); // an empty filter filters nothing
});
test('another stops folder that brings its own lists is held to them', () => {
  const req = { stops: ['a'], tags: [{ tag: 'view:np', viewports: ['phone'] }] };
  const p = completenessPlan({ stopsDir: '/x', required: req });
  assert.equal(p.full, true); assert.equal(p.stops, req.stops); assert.equal(p.tags, req.tags);
});
test('applyCompleteness adds the static and the coverage problems to the run and turns ok off', () => {
  const plan = { stops: ['a', 'b'], tags: need };
  const r = { ok: true, problems: [], frames: [fr('phone', ['view:np'])] };
  applyCompleteness(r, [stop('a')], plan);
  assert.equal(r.ok, false);
  assert.match(r.problems.join('\n'), /stop b is required/); assert.match(r.problems.join('\n'), /"sheet:half" at phone/); assert.match(r.problems.join('\n'), /"view:np" at desktop/);
});
test('applyCompleteness leaves a complete tour ok and returns the tags seen per size', () => {
  const r = { ok: true, problems: [], frames: [fr('phone', ['view:np', 'sheet:half']), fr('desktop', ['view:np'])] };
  const seen = applyCompleteness(r, [stop('a')], { stops: ['a'], tags: need });
  assert.equal(r.ok, true); assert.deepEqual(r.problems, []);
  assert.deepEqual([...seen.phone].sort(), ['sheet:half', 'view:np']);
});
