// The review page's own tests (W5-03): it shows what the acceptance says it shows, and a missing picture is a visible gap and, with
// --strict, a failed build. Synthetic one-pixel pictures stand in for the tour and the references (a page test, not a design test).
// node --test tests/review/build.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build, QUESTIONS, LENS_PAIRS } from './build.mjs';
import { artifactsDir } from '../site/lib/artifacts.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const base = path.join(artifactsDir(), 'review-test');
const put = (f) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, PNG); };
const lensText = [{ id: 'pattern', name: 'Pattern', title: 'Ridges and troughs', subtitle: '', guide: 'Yes, this is the pressure pattern.' }];

function fixture(name, { drop = [] } = {}) {
  const root = path.join(base, name);
  fs.rmSync(root, { recursive: true, force: true });
  const files = [];
  for (const vp of ['phone', 'desktop']) {
    for (const k of ['63-ground-compare--dark-paper', '63-ground-compare--dark-night', '24-legend--open', '60-guide--answer', '30-home--week', '50-timeline', ...LENS_PAIRS.flatMap((l) => [l.frame, l.night].filter(Boolean))]) files.push(path.join(root, 'tour', 'new', `${k}--${vp}.png`));
  }
  for (const l of LENS_PAIRS) for (const r of [l.ref, l.ref2].filter(Boolean)) files.push(path.join(root, 'refs', r));
  files.push(path.join(root, 'sfmm', 'shot-phone.png'), path.join(root, 'sfmm', 'shot-desktop.png'));
  for (const f of files) if (!drop.some((d) => f.includes(d))) put(f);
  return { tour: path.join(root, 'tour'), refs: path.join(root, 'refs'), sfmm: path.join(root, 'sfmm'), out: path.join(root, 'out'), lensText };
}

test('the page shows Paper and Night, phone and desktop, beside the ECMWF anomaly chart', async () => {
  const o = fixture('full');
  const r = await build(o);
  const html = fs.readFileSync(r.file, 'utf8');
  assert.deepEqual(r.missing, []);
  for (const vp of ['phone', 'desktop']) for (const g of ['Paper', 'Night']) assert.match(html, new RegExp(`alt="${g} ground, dark theme, ${vp}"`));
  assert.match(html, /ec_extended_anomaly_z500\.png/);
});
test('each Paper and Night image carries its own label, so a page that stacks them at phone width still says which is which', async () => {
  const html = fs.readFileSync((await build(fixture('labels'))).file, 'utf8');
  const cells = [...html.matchAll(/<div class="gcell (paper|night) (phone|desktop)"><h3 class="gh">([^<]*)<\/h3><figure><img/g)];
  assert.deepEqual(cells.map((m) => m[3]), ['Paper ground, phone', 'Night ground, phone', 'Paper ground, desktop', 'Night ground, desktop']);
  assert.ok(!/<h3 class="gh gh-(paper|night)">/.test(html), 'a column heading outside the cells would stack above all four images at phone width');
});
test('every listed lens is there beside its reference, and the lenses without one say so', async () => {
  const html = fs.readFileSync((await build(fixture('lenses'))).file, 'utf8');
  for (const l of LENS_PAIRS) assert.match(html, new RegExp(`id="lens-${l.id}"`));
  for (const r of ['ec_medium_mslp_wind200.png', 'ec_medium-rain-acc.png', 'ec_extended-anomaly-2t.png']) assert.match(html, new RegExp(r.replace('.', '\\.')));
  assert.equal((html.match(/no reference chart/g) || []).length, LENS_PAIRS.filter((l) => !l.ref).length);
});
test('the legend and the guide are shown as pictures and as words', async () => {
  const html = fs.readFileSync((await build(fixture('guide'))).file, 'utf8');
  assert.match(html, /alt="legend open, phone"/); assert.match(html, /alt="guide, answer first, desktop"/);
  assert.match(html, /Yes, this is the pressure pattern\./);
});
test('the sf-microclimate-map screenshots sit beside the home and timeline frames', async () => {
  const html = fs.readFileSync((await build(fixture('sfmm'))).file, 'utf8');
  for (const w of ['Home', 'Timeline']) for (const vp of ['phone', 'desktop']) { assert.match(html, new RegExp(`alt="sf-microclimate-map, ${w} ${vp}"`)); assert.match(html, new RegExp(`alt="weather-story-explorer ${w} ${vp}"`)); }
});
test("Josh's five questions are on the page, each with answers", async () => {
  const html = fs.readFileSync((await build(fixture('questions'))).file, 'utf8');
  assert.equal(QUESTIONS.length, 5);
  for (const q of QUESTIONS) { assert.ok(html.includes(q.q.replace(/"/g, '&quot;')), q.q); assert.ok((html.match(new RegExp(`name="${q.id}"`, 'g')) || []).length >= 2); }
  assert.match(html, /Paper or Night in the dark theme\?/); assert.match(html, /6 dam or 4 dam lines\?/); assert.match(html, /Which element did points 4 and 14 mean\?/);
});
test('a missing picture is a labelled gap on the page and in the result, never silently dropped', async () => {
  const r = await build(fixture('gap', { drop: ['63-ground-compare--dark-night--phone', 'ec_extended-anomaly-2t'] }));
  const html = fs.readFileSync(r.file, 'utf8');
  assert.ok(r.missing.some((m) => /Night ground, dark theme, phone/.test(m)));
  assert.ok(r.missing.some((m) => /ec_extended-anomaly-2t/.test(m)));
  assert.match(html, /class="gap[^"]*" role="img" aria-label="missing: Night ground, dark theme, phone"/);
});
test('--strict fails the build when a picture is missing and passes when none is', () => {
  const run = (o) => spawnSync(process.execPath, [fileURLToPath(new URL('./build.mjs', import.meta.url)), '--tour', o.tour, '--refs', o.refs, '--sfmm', o.sfmm, '--out', o.out, '--strict'], { encoding: 'utf8' });
  const bad = run(fixture('strict-bad', { drop: ['ec_medium_mslp_wind200'] }));
  assert.equal(bad.status, 1, bad.stdout + bad.stderr); assert.match(bad.stdout, /missing: reference: ec_medium_mslp_wind200\.png/);
  const good = run(fixture('strict-good'));
  assert.equal(good.status, 0, good.stdout + good.stderr);
});
test('--inline embeds the pictures: the page stands alone', async () => {
  const html = fs.readFileSync((await build({ ...fixture('inline'), inline: true })).file, 'utf8');
  assert.match(html, /src="data:image\/png;base64,/); assert.doesNotMatch(html, /src="img\//);
});
