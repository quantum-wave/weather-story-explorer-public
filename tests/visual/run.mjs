// node tests/visual/run.mjs [--only id,id] [--viewports phone,desktop] [--out dir] [--stops dir] [--baseline-dir dir]
//                           [--save-baseline] [--gate-pixels] [--references dir]
// Drives every tour stop at phone and desktop, writes PNGs and contact-sheet.html under $WSE_ARTIFACTS/visual/ and exits 1 when
// a gated stop has a layout offender, a stop fails to run, or (with --gate-pixels) a diff exceeds its tolerance.
// --required file.json  hold a run of another stops folder to its own lists ({ stops, tags }); used by the gate's own tests.
// --save-baseline copies this run's PNGs into the baseline folder; baselines are approved by Josh, an agent never commits them.
import fs from 'node:fs';
import path from 'node:path';
import { runTour, loadStops, VISUAL_DIR } from './lib/tour.mjs';
import { completenessPlan, applyCompleteness } from './lib/coverage.mjs';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const has = (n) => args.includes(n);
const list = (v) => (v ? v.split(',').filter(Boolean) : undefined);

try {
  const r = await runTour({
    only: list(opt('--only')), viewports: list(opt('--viewports')), out: opt('--out'), stopsDir: opt('--stops'), baselineDir: opt('--baseline-dir'),
    saveBaseline: has('--save-baseline'), gatePixels: has('--gate-pixels'), referencesDir: opt('--references'),
  });
  const failing = r.frames.filter((f) => f.layout.offenders.length);
  // The completeness gate (W5-03, coverage.mjs completenessPlan): on a full run (no --only, no --viewports, the real stops) every stop is
  // gated and present and the states the page was seen in cover every required tag at both sizes. A filtered run is a debugging run and
  // skips it, saying so. tests/visual/lib/run-gate.test.mjs runs this file on a tiny folder to prove the wiring.
  const reqFile = opt('--required');
  const plan = completenessPlan({ only: list(opt('--only')), viewports: list(opt('--viewports')), stopsDir: opt('--stops'), required: reqFile ? JSON.parse(fs.readFileSync(reqFile, 'utf8')) : undefined });
  if (plan.full) {
    const stops = await loadStops(path.resolve(opt('--stops') || path.join(VISUAL_DIR, 'stops')));
    const seen = applyCompleteness(r, stops, plan);
    fs.writeFileSync(path.join(r.outDir, 'coverage.json'), JSON.stringify({ phone: [...seen.phone].sort(), desktop: [...seen.desktop].sort() }, null, 1));
  } else console.log(`TOUR: filtered run (${plan.why}), completeness gate skipped`);
  console.log(`TOUR: ${r.frames.length} frames, ${failing.length} with layout offenders (${failing.filter((f) => f.gate).length} gated); sheet ${r.sheet}`);
  for (const p of r.problems) console.log('FAIL ' + p);
  console.log(r.ok ? 'TOUR: passed' : 'TOUR: FAILED');
  process.exit(r.ok ? 0 : 1);
} catch (e) {
  console.error('TOUR: error', e?.stack || e);
  process.exit(2);
}
