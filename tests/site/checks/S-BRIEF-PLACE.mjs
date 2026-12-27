// S-BRIEF-PLACE (C2-01): brief me on any place. With the app focused on a place other than home (a trip, a person, a place), the pill
// offers a short briefing of that place alone. Real pointer events (tests/site/lib/input.mjs): a real tap or click on the place's card
// focuses it, a real click on the pill starts the briefing, it runs to the end card at testRate 20 and Close restores the focused state.
// Nothing here waits on wall-clock time: a wait is the page's own state (the player's state, the card's data attributes).
// A seeded person named 'Zzyx Testperson' proves the privacy rule: the name is on the card and in no request, no location.hash value during
// the run and no localStorage entry other than the pins store.
import * as inp from '../lib/input.mjs';
import { Browser } from '../lib/cdp.mjs';

export const id = 'S-BRIEF-PLACE';
export const tier = 'full';
export const freshProfile = true;
export const timeoutMs = 600000;
export const data = ['synthetic-15d'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const READY = 'window.__wse && window.__wse.ready === true && window.__wse.storyReady === true && !!window.__wse.ui && !!window.__wse.ui.brief';
const VPS = [{ name: 'phone', w: 390, h: 844, phone: true }, { name: 'desktop', w: 1440, h: 900, phone: false }];
const NAME = 'Zzyx Testperson';
const RAINISH = /rain likely|rain possible|heavy rain|light rain|\bdry\b|°/i;
const addDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);

async function boot(page, url, vp) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: vp.phone ? 2 : 1, mobile: !!vp.phone });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: !!vp.phone, maxTouchPoints: 5 });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await page.goto(new URL('css/tokens.css', url).href); await page.eval('localStorage.clear()');
  await page.goto(url);
  await page.waitFor(READY, { timeout: 60000 });
  await page.eval(`(async () => { (await import(new URL('js/time/clock.js', document.baseURI).href)).pause(); })()`);
  await sleep(300);
}
const STATE = `(() => { const s = __wse.store.get(); return { view: s.view, lens: s.lens, t: s.t, focus: s.focus ?? null, expanded: !!s.expanded,
  overlays: s.overlays, range: s.range, sheet: s.sheet, xf: __wse.renderer.getTransform(), hash: location.hash }; })()`;
const rectOf = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; })()`;
const pillText = (page) => page.eval(`(document.getElementById('brief-pill') || {}).textContent || ''`).then((s) => s.replace(/\s+/g, ' ').trim());
const closed = (page) => page.waitFor(`!document.getElementById('app').hasAttribute('data-brief') && !document.getElementById('brief-card')`, { timeout: 8000 });
const setSheet = async (page, s) => { await page.eval(`__wse.store.set({ sheet: ${JSON.stringify(s)} })`); await sleep(650); };
/** Resolves when the camera transform has been still for 4 frames and 360 ms of the page's own clock. */
const settled = (page) => page.eval(`new Promise((done) => { const t0 = performance.now(); let last = '', since = 0, frames = 0;
  const f = (now) => { const x = JSON.stringify(window.__wse.renderer.getTransform());
    if (x !== last) { last = x; since = now; frames = 0; } else frames++;
    if ((frames >= 4 && now - since >= 360) || now - t0 > 10000) done(true); else requestAnimationFrame(f); };
  requestAnimationFrame(f); })`);

function sameState(a, b, assert, tag) {
  assert.equal(b.expanded, a.expanded, `${tag}: expanded`);
  assert.deepEqual(b.overlays, a.overlays, `${tag}: overlays`);
  assert.equal(b.range, a.range, `${tag}: range`);
  assert.equal(b.sheet, a.sheet, `${tag}: sheet snap`);
  assert.equal(b.view, a.view, `${tag}: view`);
  assert.equal(b.lens, a.lens, `${tag}: lens`);
  assert.ok(Math.abs(b.t - a.t) <= 0.01, `${tag}: t ${a.t} -> ${b.t}`);
  assert.deepEqual(b.focus, a.focus, `${tag}: focus`);
  assert.equal(b.hash, a.hash, `${tag}: location.hash`);
  assert.ok(Math.abs(a.xf.k - b.xf.k) <= 0.001, `${tag}: k ${a.xf.k} vs ${b.xf.k}`);
  assert.ok(Math.abs(a.xf.tx - b.xf.tx) <= 1 && Math.abs(a.xf.ty - b.xf.ty) <= 1, `${tag}: pan`);
}

/** Tap (phone) or click (desktop) the card head of a place, the way a person focuses it. */
async function focusByCard(page, vp, key) {
  const sel = key.startsWith('pin:') ? `.person[data-pin="${key.slice(4)}"] .person-main` : `.card[data-key="${key}"] .card-head`; // people are rows, trips are cards
  // the card is drawn and its story loaded (a skeleton card is replaced when the forecast arrives, and a tap on it would be lost)
  await page.waitFor(`!!document.querySelector(${JSON.stringify(sel)}) && !document.querySelector(${JSON.stringify(sel)}).closest('.card, .person')?.classList.contains('is-loading')`, { timeout: 20000 });
  // Adding a pin makes the app focus it a moment later (and scroll its row into view): let that finish, then start from no focus so
  // the wait below sees this tap and the card is not moving when it is pressed.
  await page.waitFor(`!!__wse.store.get().focus`, { timeout: 20000 });
  await page.eval(`__wse.store.set({ focus: null })`);
  if (vp.phone) await setSheet(page, 'full');
  await page.eval(`new Promise((done) => { const e = document.querySelector(${JSON.stringify(sel)}); let last = null, n = 0;
    const f = () => { const t = e.getBoundingClientRect().top; if (t === last) n++; else { n = 0; last = t; } if (n >= 10) done(true); else requestAnimationFrame(f); }; requestAnimationFrame(f); })`);
  if (vp.phone) await inp.tap(page, sel); else await inp.click(page, sel);
  await page.waitFor(`(__wse.store.get().focus || {}).kind === ${JSON.stringify(key.startsWith('pin:') ? 'person' : 'trip')}`, { timeout: 8000 });
  if (vp.phone) await setSheet(page, 'peek');
  await settled(page);
}
/** H1 on screen: during each beat the chart's own zoom never exceeds the cap of the beat's stamp (the k the page had drawn when the beat ended, after the camera glide into it). */
const CAP = { high: 3, medium: 2, low: 1.4, 'pattern-only': 1, none: 1 };
function capsOnScreen(r, assert, tag) {
  let seen = 0;
  for (const b of r.script.beats) {
    const k = r.rec.perBeat[b.id];
    if (!b.sure || k === undefined) continue;
    seen++;
    assert.ok(k <= CAP[b.sure.level] + 0.05, `${tag}: ${b.id} drawn at k ${k}, its stamp (${b.sure.level}) allows ${CAP[b.sure.level]}`);
  }
  assert.ok(seen >= 3, `${tag}: the zoom was measured on ${seen} beats`);
}
/** Run the briefing from the pill to the end card at testRate 20, recording beats, the hash and every localStorage key. */
async function runToEnd(page, assert, T) {
  await page.eval(`(() => { window.__rec = { beats: [], hashes: new Set(), text: '', maxK: 0 }; (function f() { __rec.maxK = Math.max(__rec.maxK, __wse.renderer.getTransform().k); const bb = (document.getElementById('brief-card') || {}).dataset; if (bb) { (__rec.perBeat = __rec.perBeat || {})[bb.beat] = __wse.renderer.getTransform().k; } if (!__rec.stop) requestAnimationFrame(f); })(); const card = () => document.getElementById('brief-card');
    const note = () => { const c = card(); if (!c) return; const id = c.dataset.beat; if (id && __rec.beats[__rec.beats.length - 1] !== id) __rec.beats.push(id); __rec.text += ' ' + c.textContent; __rec.hashes.add(location.hash); };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    __wse.store.subscribe(() => { __rec.hashes.add(location.hash); }); })()`);
  await page.eval(`__wse.ui.brief.testRate = 20`);
  await inp.click(page, '#brief-pill');
  await page.waitFor(`document.getElementById('app').hasAttribute('data-brief') && !!document.getElementById('brief-card')`, { timeout: 30000 });
  assert.equal(await page.eval('__wse.store.get().playing'), false, T('store.playing is false while the briefing plays'));
  assert.equal(await page.eval('__wse.store.get().overlays.doubt'), true, T('the doubt overlay is on'));
  await page.waitFor(`__wse.ui.brief.player() && __wse.ui.brief.player().state() === 'ended'`, { timeout: 90000 });
  const script = await page.eval(`__wse.ui.brief.script()`);
  const rec = await page.eval(`(() => { __rec.stop = true; return { beats: __rec.beats, hashes: [...__rec.hashes], text: __rec.text, maxK: __rec.maxK, perBeat: __rec.perBeat }; })()`);
  assert.deepEqual(rec.beats, script.beats.map((b) => b.id), T('the beats arrived in script order'));
  return { script, rec };
}

export async function run({ page, baseUrl, assert, fixture }) {
  const tag = (s) => `[${fixture}] ${s}`;
  const oneViewport = async (page, vp) => {
    const T = (s) => tag(`${vp.name}: ${s}`);
    await boot(page, baseUrl, vp);
    const homeText = await pillText(page);
    assert.ok(!/^Play briefing for/.test(homeText) && /briefing/i.test(homeText), T('with no focus the pill reads as for home: ' + homeText));
    // seed: a person, a trip in the detail range, a trip wholly in days 8-15; none of them in home's city
    await page.eval(`(() => { const c = __wse.pins.home();
      __wse.pins.add({ kind: 'person', name: ${JSON.stringify(NAME)}, city: { ...c, id: 5746545, name: 'Portland', lat: 45.52, lon: -122.68, admin: 'OR', cc: 'US' } }); })()`);
    const cov = await page.eval(`(() => { const s = __wse.ui.home.stories.get('home'); const c = s && s.days.coverage; return c && { firstDate: c.firstDate }; })()`);
    const trip = (label, city, a, b) => `__wse.pins.addTrip({ label: ${JSON.stringify(label)}, city: { ...__wse.pins.home(), ...${JSON.stringify(city)} }, start: ${JSON.stringify(addDays(cov.firstDate, a - 1))}, end: ${JSON.stringify(addDays(cov.firstDate, b - 1))} })`;
    await page.eval(`(() => { ${trip('Near trip', { id: 5509952, name: 'Reno', lat: 39.53, lon: -119.81, admin: 'NV', cc: 'US' }, 3, 5)}; ${trip('Far trip', { id: 5419384, name: 'Denver', lat: 39.74, lon: -104.98, admin: 'CO', cc: 'US' }, 12, 14)}; })()`);
    await sleep(500);
    const ids = await page.eval(`({ trips: __wse.pins.trips().map((t) => ({ id: t.id, label: t.label })), person: __wse.pins.all().find((p) => p.name === ${JSON.stringify(NAME)}).id })`);
    const near = ids.trips.find((t) => t.label === 'Near trip').id, far = ids.trips.find((t) => t.label === 'Far trip').id;

    // ---------- a trip in the detail range ----------
    await focusByCard(page, vp, `trip:${near}`);
    const f1 = await page.eval('__wse.store.get().focus');
    assert.equal(f1.kind, 'trip', T('a tap on the trip card focuses the trip: ' + JSON.stringify(f1)));
    await page.waitFor(`/^Play briefing for /.test(document.getElementById('brief-pill').textContent)`, { timeout: 10000 });
    const sc0 = await page.eval(`__wse.ui.brief.script().totalMs`);
    const want = `Play briefing for ${f1.label} · about ${Math.max(5, Math.round(sc0 / 5000) * 5)} s`;
    assert.equal(await pillText(page), want, T('the pill names the focused place and its length'));
    const pill = await page.eval(rectOf('#brief-pill'));
    assert.ok(pill && pill.w > 0, T('the pill is on screen'));
    assert.ok(await page.eval(`(() => { const p = document.getElementById('brief-pill'), r = p.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return document.querySelectorAll('.brief-pill').length === 1 && (!!p.closest('.play-slot') || p.parentElement.id === 'stage') && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight + 0.5 && !!t && p.contains(t); })()`), T('one pill, whole and on top, in the panel under the place\'s own words or on the map'));
    assert.ok(pill.h >= (vp.phone ? 44 : 32) - 0.5, T('the pill is tall enough to press: ' + pill.h));
    const pre = await page.eval(STATE);
    const a = await runToEnd(page, assert, T);
    const ch = a.script.beats.map((b) => b.chapter);
    assert.deepEqual(ch, ['title', 'picture', ...(a.script.beats.some((b) => b.hook) ? ['picture', 'picture'] : []), 'home', 'home', 'trip', 'sure', 'end'], T('title, picture, the home form in two beats, the trip, sure, end: ' + ch.join(',')));
    assert.ok(a.script.totalMs >= 15000 && a.script.totalMs <= 45000, T('totalMs is 15 to 45 s: ' + a.script.totalMs));
    assert.ok(!ch.includes('people'), T('no people beat'));
    for (const b of a.script.beats.filter((x) => x.camera)) { assert.ok(Math.abs(b.camera.lat - f1.lat) < 1e-6 && Math.abs(b.camera.lon - f1.lon) < 1e-6, T(`${b.id}: the camera is on the focused place`)); }
    assert.match(a.script.beats[0].title, /Near trip/, T('the title beat names the trip'));
    assert.ok(!/San Francisco/.test(a.rec.text), T('nothing on the card names home'));
    capsOnScreen(a, assert, T('trip'));
    assert.equal(await page.eval(`!!document.querySelector('#brief-card [data-act="add"]:not([hidden])')`), false, T('the end card does not invite an add'));
    const ls = await page.eval(`JSON.parse(localStorage.getItem('wse.v1.brief') || 'null')`);
    assert.equal(ls, null, T('a briefing of one place keeps no seen record (only the full briefing marks a run as seen)'));
    await inp.click(page, '#brief-card [data-act="close"]');
    await closed(page);
    await sleep(900);
    sameState(pre, await page.eval(STATE), assert, T('Close restores the focused state'));
    assert.equal(await pillText(page), want.replace(/ \d+ s$/, (m) => m), T('the pill still offers the same place after Close'));

    // ---------- a person: the name is on the card and nowhere else ----------
    await focusByCard(page, vp, `pin:${ids.person}`);
    const f2 = await page.eval('__wse.store.get().focus');
    assert.equal(f2.kind, 'person', T('a tap on the person card focuses the person'));
    assert.ok(!JSON.stringify(f2).includes('Zzyx'), T('the focus itself carries only the city'));
    await page.waitFor(`/^Play briefing for Portland/.test(document.getElementById('brief-pill').textContent)`, { timeout: 10000 });
    assert.ok(!(await pillText(page)).includes('Zzyx'), T('the pill carries no name'));
    const pre2 = await page.eval(STATE);
    const b = await runToEnd(page, assert, T);
    assert.ok(b.rec.text.includes(NAME), T('the person’s name is on the card'));
    assert.ok(!b.script.beats.some((x) => x.chapter === 'people'), T('a person briefing has no people chapter'));
    assert.ok(b.script.totalMs >= 15000 && b.script.totalMs <= 45000, T('totalMs: ' + b.script.totalMs));
    for (const h of b.rec.hashes) assert.ok(!/zzyx|testperson/i.test(decodeURIComponent(h)), T('the hash never carries the name: ' + h));
    const stored = await page.eval(`Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])`);
    for (const [k, v] of stored) if (k !== 'wse.v1.store') assert.ok(!/zzyx|testperson/i.test(k + v), T(`localStorage ${k} carries no name`));
    assert.ok(stored.some(([k, v]) => k === 'wse.v1.store' && /Zzyx/.test(v)), T('the pins store is where the name lives'));
    const urls = await page.eval(`performance.getEntriesByType('resource').map((e) => decodeURIComponent(e.name))`);
    assert.ok(urls.length > 5 && urls.every((u) => !/zzyx|testperson/i.test(u)), T('no request carries the name'));
    assert.deepEqual(page.externalRequests || [], [], T('no request left the origin'));
    await inp.key(page, null, 'Escape');
    await closed(page);
    await sleep(900);
    sameState(pre2, await page.eval(STATE), assert, T('Close restores the person focus'));

    // ---------- a second person in the same city: the tap briefs that person, not the first one in Portland ----------
    const NAME2 = 'Ada Second';
    await page.eval(`(() => { const c = __wse.pins.home();
      __wse.pins.add({ kind: 'person', name: ${JSON.stringify(NAME2)}, city: { ...c, id: 5746545, name: 'Portland', lat: 45.52, lon: -122.68, admin: 'OR', cc: 'US' } }); })()`);
    const id2 = await page.eval(`__wse.pins.all().find((p) => p.name === ${JSON.stringify(NAME2)}).id`);
    await focusByCard(page, vp, `pin:${id2}`);
    await page.waitFor(`/^Play briefing for Portland/.test(document.getElementById('brief-pill').textContent)`, { timeout: 10000 });
    const t2 = await page.eval(`__wse.ui.brief.script().beats[0].title`);
    assert.ok(t2.includes(NAME2) && !t2.includes(NAME), T('a tap on the second Portland person briefs that person: ' + t2));
    await focusByCard(page, vp, `pin:${ids.person}`);
    await page.waitFor(`__wse.ui.brief.script().beats[0].title.includes(${JSON.stringify(NAME)})`, { timeout: 10000 });
    assert.ok(!(await page.eval(`__wse.ui.brief.script().beats[0].title`)).includes(NAME2), T('and a tap back on the first briefs the first'));
    // the same from the map's own dot, where the focus reads the same for both people (one city)
    await page.eval(`__wse.pins.focus(${JSON.stringify(id2)})`);
    await page.waitFor(`__wse.ui.brief.script().beats[0].title.includes(${JSON.stringify(NAME2)})`, { timeout: 10000 });

    // ---------- a trip wholly in days 8-15: the pill still offers it; nothing day-level, no zoom ----------
    await focusByCard(page, vp, `trip:${far}`);
    await page.waitFor(`/^Play briefing for Denver/.test(document.getElementById('brief-pill').textContent)`, { timeout: 10000 });
    const sc = await page.eval(`__wse.ui.brief.script()`);
    const c = await runToEnd(page, assert, T);
    assert.deepEqual(c.script.beats.map((x) => x.chapter), ['title', 'picture', 'trip', 'sure', 'end'], T('a far trip: title, picture, trip, sure, end'));
    const tripBeat = c.script.beats.find((x) => x.chapter === 'trip');
    assert.ok(/^This trip/.test(tripBeat.kicker) && !/Your next trip/.test(tripBeat.kicker), T('a place briefing of one trip never says "Your next trip": ' + tripBeat.kicker));
    for (const x of c.script.beats) {
      assert.ok(x.camera === null || x.camera.zoom === 1, T(`${x.id}: no zoom`));
      for (const l of x.lines) assert.doesNotMatch(l, RAINISH, T(`${x.id}: no day-level word: ${l}`));
    }
    capsOnScreen(c, assert, T('far trip'));
    for (const x of c.script.beats) assert.ok((c.rec.perBeat[x.id] || 1) <= 1.05, T(`${x.id}: on screen the chart never zooms in on a trip wholly in days 8-15: k ${c.rec.perBeat[x.id]}`));
    assert.ok(c.script.totalMs >= 15000 && c.script.totalMs <= 45000 && sc.totalMs === c.script.totalMs, T('totalMs: ' + c.script.totalMs));
    await inp.click(page, '#brief-card [data-act="close"]');
    await closed(page);
    await sleep(500);

    // ---------- back to home: the pill reads as it does for home ----------
    if (vp.phone) await setSheet(page, 'full');
    if (vp.phone) await inp.tap(page, '.card[data-key="home"] .card-head'); else await inp.click(page, '.card[data-key="home"] .card-head');
    if (vp.phone) await setSheet(page, 'peek');
    await page.waitFor(`!/^Play briefing for/.test(document.getElementById('brief-pill').textContent)`, { timeout: 10000 });
    assert.ok(/briefing/i.test(await pillText(page)), T('focused on home, the pill reads as for home: ' + await pillText(page)));
    assert.deepEqual(page.errors(), [], T('no console errors: ' + JSON.stringify(page.errors())));
  };
  const br2 = await Browser.launch({ baseUrl });
  try {
    const desk = await br2.newPage();
    const res = await Promise.allSettled([oneViewport(page, VPS[0]), oneViewport(desk, VPS[1])]);
    res.forEach((r, i) => { if (r.status === 'rejected') console.error('[S-BRIEF-PLACE]', VPS[i].name, String(r.reason && r.reason.message || r.reason).split('\n')[0]); });
    const bad = res.filter((r) => r.status === 'rejected').map((r) => r.reason);
    if (bad.length) { const e = bad[0]; if (bad.length > 1) e.message = bad.map((x) => String(x && x.message || x).split('\n')[0]).join(' AND '); throw e; }
  } finally { await br2.close(); }
}
