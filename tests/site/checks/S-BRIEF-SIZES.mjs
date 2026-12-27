// S-BRIEF-SIZES: The Briefing's card on the screens S-BRIEF does not walk: a small phone (375 x 667), a 320 px phone, a landscape phone,
// a tablet and a narrow desktop, on the fixture as it is and on a live-like copy whose run is old (stale); and a live morning (the 00Z run
// at 9 am in San Francisco, when a zone's words stand over the strip). On every beat: the card is on
// screen and within its limit, nothing on it is cut, it meets neither the legend, the timeline nor the chip, the beat's place is in the
// open part of the map, the map's room does not change, the data label is on screen, and every target is big enough to press.
import path from 'node:path';
import { startServer } from '../lib/server.mjs';
import { Browser } from '../lib/cdp.mjs';
import { makeLiveLike } from '../lib/livelike.mjs';
import { fakeClockScript } from '../lib/fakeclock.mjs';
import { artifactTmp } from '../lib/artifacts.mjs';
import * as inp from '../lib/input.mjs';

export const id = 'S-BRIEF-SIZES';
export const tier = 'full';
export const freshProfile = true;
export const timeoutMs = 600000;
export const data = ['recorded'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const READY = 'window.__wse && window.__wse.ready === true && window.__wse.storyReady === true && !!window.__wse.ui && !!window.__wse.ui.brief';
const SIZES = [
  { name: 'small phone', w: 375, h: 667, touch: true, max: 296, docked: true },
  { name: '320 px phone', w: 320, h: 640, touch: true, max: 300, docked: true }, // two 44 px targets a row leave no smaller card for a wrapped heading
  { name: 'landscape phone', w: 844, h: 390, touch: true, max: 296 },
  { name: 'small landscape phone', w: 667, h: 375, touch: true, max: 296 },
  { name: 'tablet', w: 820, h: 1180, touch: true, max: 236, wide: true },
  { name: 'narrow desktop', w: 1000, h: 800, touch: false, max: 296, wide: true },
];
const addDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);

const LOOK = `(() => {
  const box = (e) => { if (!e || e.hidden || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return r.width && r.height ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null; };
  const c = document.getElementById('brief-card'), chip = document.getElementById('expanded-sample'), lab = c.querySelector('.brief-label');
  const cb = c.getBoundingClientRect(), cut = [];
  for (const e of c.querySelectorAll('p, h2, b, button, .brief-btn-text')) { if (e.closest('.brief-live') || !e.getClientRects().length) continue; const r = e.getBoundingClientRect();
    if (r.left < cb.left - .5 || r.right > cb.right + .5 || r.bottom > cb.bottom + .5 || r.top < cb.top - .5 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') cut.push([e.className || e.tagName, e.textContent.slice(0, 40)]); }
  const b = __wse.ui.brief.player().beat(), p = b.place && b.camera ? __wse.renderer.project([b.place.lon, b.place.lat]) : null;
  return { beat: b.id, card: box(c), legend: box(document.querySelector('.mlg')), tl: box(document.getElementById('timeline')), chip: box(chip) && { ...box(chip), text: chip.textContent, whole: chip.scrollWidth <= chip.clientWidth + 1 },
    label: box(lab) ? lab.textContent : '', cut, place: p && { x: p[0], y: p[1] }, pad: JSON.stringify(window.__pads.at(-1)), type: c.dataset.type,
    svgText: Math.min(...[...c.querySelectorAll('.brief-strip svg text')].map((t) => { const k = t.getScreenCTM(); return parseFloat(getComputedStyle(t).fontSize) * Math.sqrt(Math.abs(k.a * k.d - k.b * k.c)); })), noted: !!c.querySelector('.strip-noted'),
    say: [...c.querySelectorAll('.brief-line')].map((e) => e.textContent).join(' ').replace(/\u00a0/g, ' '), size: parseFloat(getComputedStyle(c.querySelector('.brief-line') || c).fontSize),
    small: Math.min(...[...c.querySelectorAll('p, b, .brief-btn-text, .brief-days *')].filter((e) => e.getClientRects().length && !e.closest('.brief-live')).map((e) => parseFloat(getComputedStyle(e).fontSize))),
    btns: [...c.querySelectorAll('button')].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { act: e.dataset.act, w: r.width, h: r.height, on: !!hit && e.contains(hit) }; }) }; })()`;
const hits = (a, b) => !!a && !!b && a.l < b.r - .5 && a.r > b.l + .5 && a.t < b.b - .5 && a.b > b.t + .5;

async function walk(page, url, vp, assert, tag, want) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: !!vp.touch });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: !!vp.touch, maxTouchPoints: 5 });
  if (vp.now) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: fakeClockScript(vp.now) });
  await page.goto(new URL('css/tokens.css', url).href); await page.eval('localStorage.clear()');
  await page.goto(url);
  await page.waitFor(READY, { timeout: 60000 });
  await page.eval(`(async () => { (await import(new URL('js/time/clock.js', document.baseURI).href)).pause();
    const c = __wse.pins.home(), P = (name, city, id, lat, lon, admin) => __wse.pins.add({ kind: 'person', name, city: { ...c, id, name: city, lat, lon, admin, cc: 'US' } });
    P('Wilhelmina-Alexandra', 'Portland', 5746545, 45.52, -122.68, 'OR'); P('Theo', 'Seattle', 5809844, 47.61, -122.33, 'WA'); })()`);
  const first = await page.eval(`__wse.ui.home.stories.get('home').days.coverage.firstDate`);
  await page.eval(`__wse.pins.addTrip({ label: 'A long weekend by the lake', city: __wse.pins.home(), start: ${JSON.stringify(addDays(first, 2))}, end: ${JSON.stringify(addDays(first, 4))} })`);
  await sleep(500);
  await page.eval(`window.__pads = []; (() => { const r = __wse.renderer, f = r.setPadding.bind(r); r.setPadding = (p) => { window.__pads.push(p); return f(p); }; })(); __wse.ui.brief.testRate = 0.01`);
  await page.eval(`__wse.ui.brief.open()`);
  await page.waitFor(`!!document.getElementById('brief-card') && !!__wse.ui.brief.player()`, { timeout: 30000 });
  const n = await page.eval(`__wse.ui.brief.script().beats.length`), pads = new Set(), svg = []; let morning = null;
  for (let i = 0; i < n; i++) {
    if (i) { await (vp.touch ? inp.tap : inp.click)(page, '#brief-card [data-act="next"]'); await page.waitFor(`__wse.ui.brief.player().index() === ${i}`, { timeout: 15000 }); }
    await page.eval(`new Promise((done) => { const t0 = performance.now(); let last = '', since = t0; const f = (now) => { const x = JSON.stringify(__wse.renderer.getTransform()); if (x !== last) { last = x; since = now; } if (now - since > 400 || now - t0 > 8000) done(true); else requestAnimationFrame(f); }; requestAnimationFrame(f); })`);
    const s = await page.eval(LOOK), at = `${tag} ${vp.name} ${s.beat}`;
    pads.add(s.pad);
    assert.ok(s.card.t >= 0 && s.card.l >= 0 && s.card.r <= vp.w + .5 && s.card.b <= s.tl.t + .5, `${at}: the card is on screen, above the timeline (${JSON.stringify(s.card)})`);
    assert.ok(s.card.h <= vp.max + .5, `${at}: the card is ${s.card.h.toFixed(1)} px tall, at most ${vp.max} (type step ${s.type})`);
    if (vp.docked) assert.ok(Math.abs(s.card.b - s.tl.t) <= 1 && Math.abs(s.card.w - vp.w) <= 1, `${at}: the full width, standing on the timeline`);
    assert.deepEqual(s.cut, [], `${at}: nothing on the card is cut`);
    assert.ok(s.svgText === null || s.svgText >= 11.99, `${at}: the words on the strip are at least 12 px as shown (${s.svgText})`);
    if (s.svgText !== null) svg.push(s.svgText);
    if (vp.now && s.beat === 'home-near') morning = s;
    assert.ok(s.small >= 13, `${at}: the smallest text is ${s.small} px`);
    assert.ok(s.legend && s.legend.h >= 34 && s.legend.l >= 0 && s.legend.r <= vp.w, `${at}: the legend is on screen (${JSON.stringify(s.legend)})`);
    for (const [a, b, w] of [[s.card, s.legend, 'the card and the legend'], [s.card, s.chip, 'the card and the chip'], [s.legend, s.chip, 'the legend and the chip'], [s.legend, s.tl, 'the legend and the timeline']]) assert.ok(!hits(a, b), `${at}: ${w} do not meet (${JSON.stringify([a, b])})`);
    if (s.place) {
      const p = { l: s.place.x - 6, r: s.place.x + 6, t: s.place.y - 6, b: s.place.y + 6 };
      assert.ok(p.l >= 0 && p.r <= vp.w && p.t >= 0 && p.b <= s.tl.t && !hits(p, s.card) && !hits(p, s.legend) && !hits(p, s.chip), `${at}: the place is in the open part of the map (${JSON.stringify(s.place)})`);
    }
    const said = s.label || (s.chip?.whole ? s.chip.text : '');
    assert.match(said, want, `${at}: the data label is on screen ("${s.label}", chip ${JSON.stringify(s.chip)})`);
    const min = vp.wide ? 36 : 44;
    for (const b of s.btns) assert.ok(b.h >= min - .5 && b.w >= 44 - .5 && b.on, `${at}: ${b.act} is ${b.w} x ${b.h} and on top`);
  }
  if (vp.now) {
    assert.ok(svg.length >= 2 && morning?.noted, `${tag} ${vp.name}: a zone's words stand over the strip in the morning (${svg.length} beats)`);
    assert.ok(morning.say.length < 50 && morning.size === 24, `${tag} ${vp.name}: "${morning.say}" is ${morning.size} px, as drawn (24)`);
  }
  assert.equal(pads.size, 1, `${tag} ${vp.name}: the map's room never changes while the briefing plays (${[...pads]})`);
  assert.deepEqual(page.errors(), [], `${tag} ${vp.name}: no console errors`);
}

export async function run({ baseUrl, assert, dataDir }) {
  const dir = path.join(artifactTmp('s-brief-sizes-'), 'data');
  makeLiveLike(dir, dataDir, { now: Date.now() - 30 * 3600e3 });
  const srv = await startServer({ dataDir: dir });
  const am = await startServer({ dataDir: makeLiveLike(path.join(artifactTmp('s-brief-sizes-am-'), 'data'), path.join(path.dirname(dataDir), 'synthetic-15d'), { now: Date.UTC(2026, 11, 26, 1) }) });
  const NOW = Date.UTC(2026, 11, 26, 17);
  try {
    const all = async (url, tag, want, sizes) => {
      const br = await Browser.launch({ baseUrl: url });
      try { for (const vp of sizes) { const page = await br.newPage(); await walk(page, url, vp, assert, tag, want); await page.close(); } } finally { await br.close(); }
    };
    const res = []; // one after another: with the harness's own browser that is two at a time
    for (const lane of [
      () => all(baseUrl, 'recorded', /^Recorded.*not live$/, SIZES),
      () => all(srv.baseUrl, 'stale live', /^Forecast from \d+ h ago$/, SIZES.slice(0, 4)),
      () => all(srv.baseUrl, 'stale live', /^Forecast from \d+ h ago$/, [{ name: 'phone', w: 390, h: 844, touch: true, max: 296, docked: true }, { name: 'desktop', w: 1440, h: 900, touch: false, max: 236, wide: true }]),
      () => all(am.baseUrl, 'morning', /^(Synthetic .* run .+)?$/, [{ name: 'phone', w: 390, h: 844, touch: true, max: 296, docked: true, now: NOW }, { name: 'desktop', w: 1440, h: 900, touch: false, max: 236, wide: true, now: NOW }]),
    ]) res.push(...await Promise.allSettled([lane()]));
    const bad = res.filter((r) => r.status === 'rejected').map((r) => r.reason);
    if (bad.length) { const e = bad[0]; if (bad.length > 1) e.message = bad.map((x) => String(x?.message || x).split('\n')[0]).join(' AND '); throw e; }
  } finally { await srv.close(); await am.close(); }
}
