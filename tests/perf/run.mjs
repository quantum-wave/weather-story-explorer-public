#!/usr/bin/env node
// node tests/perf/run.mjs [--viewports phone,desktop] [--inject cpu|lookup|throw] [--selftest]
// TEST-10 (W5-02): measures the frame, long-task and memory budgets and writes $WSE_ARTIFACTS/perf.json; exits 1 when one is missed,
// naming the number and the stage. --inject makes a known-positive (a calibrated 8 ms CPU loop in the draw path, or a per-pixel lookup
// per view, or a frame that throws): the run is then expected to FAIL; --selftest runs all three and exits 0 only when each is caught, the
// CPU loop by the stage it was put in (the overlay), not by any stage.
import fs from 'node:fs';
import { artifactPath } from '../site/lib/artifacts.mjs';
import { measure } from './measure.mjs';
import { evaluate } from './gate.mjs';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const list = (v) => (v ? v.split(',').filter(Boolean) : undefined);

async function selftest() {
  let bad = 0;
  for (const [inject, opts, want] of [['cpu', { viewports: ['phone'], views: ['wm'], bytes: false, gestures: ['drag'], dragMs: 1500 }, /wm drag: p95 frameMs [\d.]+ ms > 24 ms \(stage overlay:/], ['lookup', { viewports: ['phone'], views: ['np', 'wm'], frames: false }, /renderer bytes/],
    ['throw', { viewports: ['phone'], views: ['wm'], bytes: false, gestures: ['drag'], dragMs: 1000 }, /wm drag: \d+ page error\(s\) in the phase, the first: exception: TypeError: injected frame error/]]) {
    const clean = inject === 'cpu' ? evaluate(await measure({ ...opts, inject: null })).filter((p) => /p95 frameMs|long task|page error|rest-quality/.test(p)) : [];
    if (clean.length) { console.log('PERF selftest: the clean run already fails, so the injection proves nothing: ' + clean.join('; ')); bad++; continue; }
    const r = await measure({ ...opts, inject, log: console.log });
    const problems = evaluate(r), hit = problems.find((p) => want.test(p));
    console.log(hit ? `PERF selftest ${inject}: caught (${hit})` : `PERF selftest ${inject}: NOT caught; problems: ${JSON.stringify(problems)}`);
    if (!hit) bad++;
  }
  console.log(bad ? 'PERF selftest: FAILED' : 'PERF selftest: passed');
  return bad ? 1 : 0;
}

try {
  if (args.includes('--selftest')) process.exit(await selftest());
  const inject = opt('--inject') || null;
  const report = await measure({ viewports: list(opt('--viewports')), inject, log: console.log });
  report.problems = evaluate(report);
  report.ok = report.problems.length === 0;
  const file = artifactPath(inject ? `perf-inject-${inject}.json` : 'perf.json');
  fs.writeFileSync(file, JSON.stringify(report, null, 1));
  console.log(`PERF: wrote ${file}`);
  for (const p of report.problems) console.log('FAIL ' + p);
  console.log(report.ok ? 'PERF: passed (headless Chromium, 4x CPU throttle; no real phone was measured)' : 'PERF: FAILED');
  process.exit(report.ok ? 0 : 1);
} catch (e) {
  console.error('PERF: error', e?.stack || e);
  process.exit(2);
}
