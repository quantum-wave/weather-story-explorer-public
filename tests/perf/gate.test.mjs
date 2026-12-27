// The perf gate's own tests (node --test tests/perf/): the budgets are the spec's numbers, a missed budget is named with its number
// and stage, and an empty measurement cannot pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BUDGETS } from './budgets.mjs';
import { endsCrisp, evaluate, percentile, summariseFrames } from './gate.mjs';
import { runPhase } from './measure.mjs';

const MB = 1048576;
const frame = (ms, composed = true, stages = {}) => ({ ms, composed, quality: 'rest', stages: { base: 0, raster: 0, contour: 0, label: 0, marks: 0, overlay: 0, cached: 0, blit: 0, ...stages } });
const phase = (view, gesture, log, longTasks = []) => ({ view, gesture, frames: summariseFrames(log), endsCrisp: true, errors: [], longTasks });
const good = () => ({
  phone: { phases: [phase('np', 'play', Array.from({ length: 50 }, () => frame(9, true, { raster: 6 })))], longTaskApi: 'ok', errors: [], bytesPeak: 30 * MB, bytesPeakView: 'np', heapPeak: 90 * MB },
  desktop: { bytesPeak: 60 * MB, bytesPeakView: 'wm', heapPeak: 100 * MB },
});

test('the budgets are the design spec numbers', () => {
  assert.equal(BUDGETS.throttle, 4); assert.equal(BUDGETS.frameP95Ms, 24); assert.equal(BUDGETS.longTaskMs, 100); assert.equal(BUDGETS.settleMs, 2000);
  assert.equal(BUDGETS.bytesPhone, 48 * MB); assert.equal(BUDGETS.bytesDesktop, 96 * MB); assert.equal(BUDGETS.heapBytes, 150 * MB); assert.equal(BUDGETS.pans, 20); assert.equal(BUDGETS.minFrames, 20); assert.equal(BUDGETS.crispWaitMs, 4000);
  assert.ok(Object.isFrozen(BUDGETS));
});
test('percentile is nearest rank', () => { assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95), 10); assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.5), 5); assert.ok(Number.isNaN(percentile([], 0.5))); });
test('a run inside every budget passes', () => assert.deepEqual(evaluate(good()), []));
test('a frame p95 over 24 ms is reported with the number and the stage', () => {
  const r = good(); r.phone.phases.push(phase('gl', 'rotate', Array.from({ length: 40 }, () => frame(31, true, { contour: 22, raster: 5 }))));
  const p = evaluate(r); assert.equal(p.length, 1); assert.match(p[0], /gl rotate: p95 frameMs 31 ms > 24 ms \(stage contour: 22 ms of the 31 ms in the slowest frames; stage p95 ms: base 0, raster 5, contour 22,/);
});
test('a cost on frames that did not compose is blamed on its own stage, not on base', () => {
  // the known-positive of tests/perf/run.mjs --selftest: 8 ms of CPU in the overlay of every frame, none of which composed
  const r = good(); r.phone.phases.push(phase('wm', 'drag', Array.from({ length: 60 }, () => frame(35, false, { overlay: 33 }))));
  const p = evaluate(r); assert.equal(p.length, 1); assert.match(p[0], /wm drag: p95 frameMs 35 ms > 24 ms \(stage overlay: 33 ms of the 35 ms/); assert.doesNotMatch(p[0], /stage base/);
});
test('cost that no named stage accounts for is reported as unattributed or blit', () => {
  const r = good(); r.phone.phases.push(phase('np', 'play', Array.from({ length: 50 }, () => frame(48.7, true, { raster: 16.3, contour: 1.5, label: 0.9 }))));
  const p = evaluate(r); assert.equal(p.length, 1); assert.match(p[0], /np play: p95 frameMs 48\.7 ms > 24 ms \(stage unattributed or blit: 30 ms of the 48\.7 ms/);
  const s = summariseFrames([frame(40, true, { raster: 10, blit: 20 })]); assert.equal(s.tail.unattributed, 10); assert.equal(s.worstStage, 'blit');
});
test('a phase with too few frames cannot be judged, however good its p95', () => {
  const few = (n) => { const r = good(); r.phone.phases.push(phase('np', 'sheet drag', Array.from({ length: n }, () => frame(5)))); return evaluate(r); };
  assert.equal(few(BUDGETS.minFrames - 1).length, 1); assert.match(few(BUDGETS.minFrames - 1)[0], /np sheet drag: only 19 frames were recorded \(at least 20 are needed\): too few frames to judge/);
  assert.deepEqual(few(BUDGETS.minFrames), []);
  const two = good(); two.phone.phases.push(phase('np', 'sheet drag', [frame(46.3), frame(23.2)])); assert.match(evaluate(two).join('|'), /too few frames to judge/);
});
test('a play phase in which the map never redrew cannot pass', () => {
  const r = good(); r.phone.phases.push(phase('wm', 'play', Array.from({ length: 80 }, () => frame(6, false, { raster: 4 }))));
  assert.match(evaluate(r).join('|'), /wm play: only 0 composed frames while playing/);
  const ok = good(); ok.phone.phases.push(phase('wm', 'play', Array.from({ length: 80 }, (_, i) => frame(6, i % 2 === 0)))); assert.deepEqual(evaluate(ok), []);
});
test('a long task over 100 ms in or after a gesture fails; one at 100 ms does not', () => {
  const r = good(); r.phone.phases[0].longTasks = [{ at: 10, ms: 100 }, { at: 400, ms: 131 }];
  const p = evaluate(r); assert.equal(p.length, 1); assert.match(p[0], /131 ms long task/);
});
test('a page error fails the phase it came in, or the run, however good the frames', () => {
  const r = good(); r.phone.phases[0].errors = ['exception: TypeError: x', 'exception: TypeError: y'];
  const p = evaluate(r); assert.equal(p.length, 1); assert.match(p[0], /np play: 2 page error\(s\) in the phase, the first: exception: TypeError: x/);
  const o = good(); o.desktop.errors = ['exception: z']; assert.match(evaluate(o).join('|'), /desktop: 1 page error\(s\) outside the phases/);
  const u = good(); delete u.phone.phases[0].errors; assert.match(evaluate(u).join('|'), /np play: the page's errors were not read/);
});
test('a phase that never comes back to the finished map fails', () => {
  const rest = { ...frame(9), crisp: true }, coarse = { ...frame(9), crisp: false }, moved = frame(3, false), warm = { ...frame(9), quality: 'rotate', warm: true };
  assert.ok(endsCrisp([coarse, rest, moved, warm])); assert.ok(!endsCrisp([rest, coarse, moved])); assert.ok(!endsCrisp([])); assert.ok(!endsCrisp([frame(9)]));
  const r = good(); r.phone.phases[0].endsCrisp = false;
  const p = evaluate(r); assert.equal(p.length, 1); assert.match(p[0], /np play: the phase does not end on a completed rest-quality frame/);
});
test('without a long-task observer the long-task budget is not met', () => {
  for (const api of ['longtask is not a supported entry type', undefined]) { const r = good(); r.phone.longTaskApi = api; const p = evaluate(r); assert.equal(p.length, 1); assert.match(p[0], /long tasks were not observed/); }
});
test('bytes over 48 MB on the phone, 96 MB on the desktop, and heap over 150 MB each fail', () => {
  const r = good(); r.phone.bytesPeak = 49 * MB; r.desktop.bytesPeak = 97 * MB; r.desktop.heapPeak = 151 * MB;
  const p = evaluate(r); assert.equal(p.length, 3); assert.match(p.join('|'), /phone: renderer bytes 49\.0 MB/); assert.match(p.join('|'), /desktop: renderer bytes 97\.0 MB/); assert.match(p.join('|'), /desktop: JS heap 151\.0 MB/);
});
test('a measurement with no frames, no bytes or no phone cannot pass', () => {
  assert.ok(evaluate({}).length >= 2);
  const r = good(); r.phone.phases = [phase('np', 'play', [])]; assert.match(evaluate(r).join('|'), /no frames were recorded/);
  const z = good(); z.phone.bytesPeak = 0; assert.match(evaluate(z).join('|'), /never above 0/);
});
test('a NaN p95 is a miss, not a pass', () => { const r = good(); r.phone.phases[0].frames.p95 = NaN; assert.match(evaluate(r).join('|'), /p95 frameMs/); });
test('per-stage numbers cover every frame in the phase, composed or not', () => {
  const s = summariseFrames([frame(5, false, { overlay: 1 }), frame(20, true, { raster: 15, base: 2 }), frame(20, true, { raster: 15, base: 2 })]);
  assert.equal(s.stages.raster, 15); assert.equal(s.worstStage, 'raster'); assert.equal(s.composed, 2); assert.equal(s.frames, 3);
  const m = summariseFrames([frame(5, false, { overlay: 1 }), frame(5, false, { overlay: 1 }), frame(20, true, { raster: 15 })]); assert.equal(m.stages.raster, 15, 'the p95 of three frames is the largest');
});
test('a phase waits a bounded time for the finished map, and judges only the frames of its window', async () => {
  for (const at of [3, Infinity]) {
    let waits = 0;
    const page = { eval: async (src) => (/frameLog\(true\)/.test(src) ? null : /frameLog\(\)/.test(src) ? [{ ms: 5, composed: true, crisp: waits > at }] : /performance\.now/.test(src) ? 100 : []) };
    const r = await runPhase(page, async () => {}, { settleMs: 2000, crispWaitMs: 1000, wait: async () => { waits++; } });
    assert.equal(r.crisp, at === 3); assert.equal(r.logged[0].crisp, false); assert.equal(waits, at === 3 ? 4 : 6);
  }
});
test('the frame log is read after the settle window, so the rest compose after a gesture is in it', async () => {
  const calls = []; let log = [];
  const page = { eval: async (src) => {
    calls.push(src.slice(0, 40));
    if (/frameLog\(true\)/.test(src)) { log = []; return null; }
    if (/frameLog\(\)/.test(src)) return log.slice();
    if (/performance\.now/.test(src)) return 100;
    return [];
  } };
  const logged = (await runPhase(page, async () => { log.push({ ms: 5, composed: false }); }, { settleMs: 2000, wait: async (ms) => { calls.push('wait ' + ms); log.push({ ms: 30, composed: true, rest: true }); } })).logged;
  assert.equal(logged.length, 2, 'the frame composed during the settle window is in the phase');
  assert.ok(calls.indexOf('wait 2000') < calls.findIndex((c) => /frameLog\(\)/.test(c)), 'the log is read after the wait');
});
