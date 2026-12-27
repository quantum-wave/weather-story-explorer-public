// Turns a perf report (see measure.mjs) into a verdict: a list of problems, each with the number and the stage that misses.
import { BUDGETS, STAGES } from './budgets.mjs';

const mb = (n) => (n / 1048576).toFixed(1);

/** The p-th percentile (0..1) of a list of numbers, by nearest rank; NaN for an empty list. */
export function percentile(xs, p) {
  if (!xs.length) return NaN;
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.ceil(p * a.length) - 1))];
}

const r2 = (n) => +n.toFixed(2);

/**
 * Summarise one phase's frame log, every frame in it (composed, moved-only and raster slices alike): p50, p95 and max of the frame
 * cost; per stage the p95 over all frames; and `tail`, the mean cost of each stage over the frames at or above the p95, which is what
 * a miss is blamed on. The 'unattributed' stage is the frame's cost minus the named stages (the blit, the flush, untimed work).
 */
export function summariseFrames(log) {
  const named = STAGES.filter((s) => s !== 'unattributed');
  const rows = log.map((f) => {
    const st = {}; let sum = 0;
    for (const s of named) { st[s] = Math.max(0, f.stages?.[s] ?? 0); sum += st[s]; }
    st.unattributed = Math.max(0, f.ms - sum);
    return { ms: f.ms, st };
  });
  const ms = rows.map((f) => f.ms), p95 = percentile(ms, 0.95), stages = {}, tail = {};
  const slow = rows.filter((f) => f.ms >= p95);
  for (const s of STAGES) {
    stages[s] = r2(percentile(rows.map((f) => f.st[s]), 0.95) || 0);
    tail[s] = r2(slow.length ? slow.reduce((n, f) => n + f.st[s], 0) / slow.length : 0);
  }
  const worst = STAGES.reduce((w, s) => (tail[s] > tail[w] ? s : w), STAGES[0]);
  const slowest = [...log].sort((a, b) => b.ms - a.ms).slice(0, 5).map((f) => ({ ms: r2(f.ms), quality: f.quality, composed: !!f.composed, ...(f.slice ? { slice: true } : {}), ...(f.warm ? { warm: true } : {}), stages: Object.fromEntries(Object.entries(f.stages || {}).filter(([, v]) => v >= 0.5).map(([k, v]) => [k, r2(v)])) }));
  return { slowest, frames: log.length, composed: log.filter((f) => f.composed).length, p50: r2(percentile(ms, 0.5) || 0), p95: r2(p95 ?? 0), max: r2(Math.max(...ms, 0)), stages, tail, worstStage: worst };
}

/** Does a phase's log end on the finished map: is its last composed frame (the warm-up aside) a rest frame with its full raster? */
export const endsCrisp = (log) => log.filter((f) => f.composed && !f.warm).at(-1)?.crisp === true;

/**
 * report: { phone: {phases: [{view, gesture, frames: summary, endsCrisp, errors: [text], longTasks: [{ms, at}]}], longTaskApi, errors, bytesPeak,
 * heapPeak}, desktop: {...} }. `errors` are the page's exceptions and console errors: those of a phase in the phase, the others beside it.
 */
export function evaluate(report, budgets = BUDGETS) {
  const problems = [];
  const phone = report.phone, desk = report.desktop;
  if (!phone?.phases?.length) problems.push('no phone phases were measured');
  for (const ph of phone?.phases || []) {
    const where = `${ph.view} ${ph.gesture}`;
    if (!ph.frames.frames) problems.push(`${where}: no frames were recorded, so the budget cannot be judged`);
    else if (ph.frames.frames < budgets.minFrames) problems.push(`${where}: only ${ph.frames.frames} frames were recorded (at least ${budgets.minFrames} are needed): too few frames to judge`);
    else if (ph.gesture === 'play' && ph.frames.composed < budgets.minComposed) problems.push(`${where}: only ${ph.frames.composed} composed frames while playing (at least ${budgets.minComposed} are needed): the map did not redraw as the clock ran`);
    else if (!(ph.frames.p95 <= budgets.frameP95Ms)) {
      const w = ph.frames.worstStage, label = w === 'unattributed' ? 'unattributed or blit' : w;
      problems.push(`${where}: p95 frameMs ${ph.frames.p95} ms > ${budgets.frameP95Ms} ms (stage ${label}: ${ph.frames.tail[w]} ms of the ${ph.frames.p95} ms in the slowest frames; stage p95 ms: ${STAGES.map((s) => `${s} ${ph.frames.stages[s]}`).join(', ')})`);
    }
    // a frame that throws is never logged, so the frames that are there say nothing about it
    if (!Array.isArray(ph.errors)) problems.push(`${where}: the page's errors were not read`);
    else if (ph.errors.length) problems.push(`${where}: ${ph.errors.length} page error(s) in the phase, the first: ${ph.errors[0]}`);
    if (ph.endsCrisp !== true) problems.push(`${where}: the phase does not end on a completed rest-quality frame`);
    for (const lt of ph.longTasks || []) if (lt.ms > budgets.longTaskMs) problems.push(`${where}: a ${lt.ms} ms long task (over ${budgets.longTaskMs} ms)`);
  }
  if (phone?.phases?.length && phone.longTaskApi !== 'ok') problems.push(`phone: long tasks were not observed (${phone.longTaskApi || 'no answer'}), so the long-task budget cannot be judged`);
  for (const [name, r] of [['phone', phone], ['desktop', desk]]) if (r?.errors?.length) problems.push(`${name}: ${r.errors.length} page error(s) outside the phases, the first: ${r.errors[0]}`);
  for (const [name, r, cap] of [['phone', phone, budgets.bytesPhone], ['desktop', desk, budgets.bytesDesktop]]) {
    if (!r) { if (name === 'phone') problems.push('no phone memory numbers'); continue; }
    if (!(r.bytesPeak > 0)) problems.push(`${name}: stats().bytes was never above 0, so the bytes budget cannot be judged`);
    else if (r.bytesPeak > cap) problems.push(`${name}: renderer bytes ${mb(r.bytesPeak)} MB > ${mb(cap)} MB after ${budgets.pans} pans (view ${r.bytesPeakView})`);
    if (!(r.heapPeak > 0)) problems.push(`${name}: no JS heap number`);
    else if (r.heapPeak > budgets.heapBytes) problems.push(`${name}: JS heap ${mb(r.heapPeak)} MB > ${mb(budgets.heapBytes)} MB`);
  }
  return problems;
}
