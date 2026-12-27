// S-BRIEF-LINK (C2-02): a link that opens the briefing. In a fresh profile (a friend: the home is still the default) a link ending in
// 'brief' shows a start card centred on the chart; nothing plays until a real tap or click on its Play; the briefing is of the linked
// place (kind 'shared', no person beat) and its end card copies a link to itself with the existing 'Link copied' toast. A link whose
// time is not in the run shows the existing notice and still offers the briefing; under reduced motion Play opens the first beat paused.
// Privacy: with a seeded person 'Zzyx Testperson' focused, the end card offers no link (a person's place is never named in a link).
import * as inp from '../lib/input.mjs';
import { Browser } from '../lib/cdp.mjs';

export const id = 'S-BRIEF-LINK';
export const tier = 'full';
export const freshProfile = true;
export const timeoutMs = 600000;
export const data = ['synthetic-15d', 'recorded'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const READY = 'window.__wse && window.__wse.ready === true && window.__wse.storyReady === true && !!window.__wse.ui && !!window.__wse.ui.brief';
const VPS = [{ name: 'phone', w: 390, h: 844, phone: true }, { name: 'desktop', w: 1440, h: 900, phone: false }];
const NAME = 'Zzyx Testperson';
const PORTLAND = { id: 5746545, name: 'Portland', lat: 45.52, lon: -122.68, admin: 'OR', cc: 'US' };
const rectOf = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; })()`;
const press = (page, vp, sel) => (vp.phone ? inp.tap(page, sel) : inp.click(page, sel));
async function pressPlay(page, vp, sel = '#brief-start [data-act="play"]') {
  const moved = await inp.still(page, '#brief-start'); // the stage resizes as the Home panel finishes loading, and the card is centred on it
  if (moved > 0) console.error(`[S-BRIEF-LINK] ${vp.name}: the start card moved ${Math.round(moved)} px before it settled`);
  await press(page, vp, sel);
}

async function open(page, url, vp, hash, reduced = false) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: vp.phone ? 2 : 1, mobile: !!vp.phone });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: !!vp.phone, maxTouchPoints: 5 });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] });
  await page.goto(new URL('css/tokens.css', url).href); await page.eval('localStorage.clear()');
  await page.goto(url + (hash || ''));
  await page.waitFor(READY, { timeout: 60000 });
}

/** A 'brief' link to Portland at the run's first data hour, built by the page's own link code (never by hand). */
async function linkHash(page) {
  return page.eval(`(async () => { const L = await import(new URL('js/links.js', document.baseURI).href);
    const s = __wse.store.get();
    return L.formatHash({ ...s, focus: { kind: 'place', placeRef: 'c${PORTLAND.id}', lat: ${PORTLAND.lat}, lon: ${PORTLAND.lon}, label: 'Portland' } }, { brief: true }); })()`);
}

export async function run({ page, baseUrl, assert, fixture }) {
  const tag = (s) => `[${fixture}] ${s}`;
  const oneViewport = async (page, vp) => {
    const T = (s) => tag(`${vp.name}: ${s}`);
    await open(page, baseUrl, vp, '');
    assert.equal(await page.eval(`!!document.getElementById('brief-start')`), false, T('a page opened without a link shows no start card'));
    const hash = await linkHash(page);
    assert.match(hash, /^#[a-z]{2}-[a-z0-9]+-\d{10}-c5746545-brief$/, T('the link names the city id and ends in brief: ' + hash));

    // ---------- a friend opens the link ----------
    await open(page, baseUrl, vp, hash);
    await page.waitFor(`!!document.getElementById('brief-start')`, { timeout: 20000 });
    const live = await page.eval(`__wse.ui.brief.script().beats.length > 0 && !!(__wse.data.getManifest() && __wse.data.getManifest().sample === false)`);
    const title = await page.eval(`document.querySelector('#brief-start .brief-start-title').textContent`);
    const secs = await page.eval(`Math.max(5, Math.round(__wse.ui.brief.script().totalMs / 5000) * 5)`);
    assert.equal(title, `Portland · a ${secs}-second briefing`, T('the start card names the place and the length'));
    const kicker = await page.eval(`(document.querySelector('#brief-start .brief-start-kicker') || {}).textContent || ''`);
    if (!live) assert.ok(kicker.length > 0, T('data that is not live: the start card carries the sample label'));
    await inp.still(page, '#timeline'); await inp.still(page, '#brief-start'); // the resting sheet has reached its height
    const card = await page.eval(rectOf('#brief-start')), stage = await page.eval(rectOf('#stage'));
    // on the phone the timeline and the sheet stand on the stage: the chart is what they leave
    const tl = await page.eval(rectOf('#timeline'));
    const cx = (card.l + card.r) / 2, cy = (card.t + card.b) / 2, sx = (stage.l + stage.r) / 2, sy = (stage.t + (vp.phone ? tl.t : stage.b)) / 2;
    assert.ok(Math.abs(cx - sx) <= 2 && Math.abs(cy - sy) <= 2, T(`the start card is centred on the chart: (${cx},${cy}) vs (${sx},${sy})`));
    assert.ok(card.l >= stage.l && card.r <= stage.r && card.t >= stage.t && card.b <= (vp.phone ? tl.t : stage.b), T('the start card is inside the chart, above the sheet and the timeline'));
    assert.ok(await page.eval(`[...document.querySelectorAll('#brief-start button')].every((b) => { const r = b.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && b.contains(t); })`), T('both its buttons are on top'));
    const play = await page.eval(rectOf('#brief-start [data-act="play"]'));
    assert.ok(play.h >= 44 - 0.5, T('Play is at least 44 px tall: ' + play.h));
    assert.equal(await page.eval(`document.querySelectorAll('#brief-start button[data-act="play"]').length`), 1, T('one Play button'));
    await sleep(1500);
    assert.equal(await page.eval(`document.getElementById('app').hasAttribute('data-brief') || !!__wse.ui.brief.isOpen()`), false, T('nothing plays before Play'));

    const sc = await page.eval(`__wse.ui.brief.script()`);
    assert.ok(sc.beats.some((b) => b.place && b.place.kind === 'shared'), T('the briefing is of the linked place, kind shared'));
    assert.ok(!sc.beats.some((b) => b.place && b.place.kind === 'person') && !sc.beats.some((b) => b.chapter === 'people'), T('no person beat'));
    await page.eval(`__wse.ui.brief.testRate = 20`);
    await pressPlay(page, vp);
    await page.waitFor(`document.getElementById('app').hasAttribute('data-brief') && !!document.getElementById('brief-card') && !document.getElementById('brief-start')`, { timeout: 30000 });
    await page.waitFor(`__wse.ui.brief.player() && __wse.ui.brief.player().state() === 'ended'`, { timeout: 90000 });
    // the copy, captured where it leaves the page: the clipboard
    await page.eval(`(() => { window.__copied = null; try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = String(t); } } }); } catch {} })()`);
    await page.waitFor(`!!document.querySelector('#brief-card [data-act="link"]:not([hidden])')`, { timeout: 5000 });
    await press(page, vp, '#brief-card [data-act="link"]');
    await page.waitFor(`window.__copied !== null`, { timeout: 5000 });
    await page.waitFor(`[...document.querySelectorAll('.wse-toast-text')].some((e) => e.textContent === 'Link copied')`, { timeout: 5000 });
    const copied = await page.eval(`window.__copied`);
    assert.match(copied, /#[a-z]{2}-[a-z0-9]+-\d{10}-c5746545-brief$/, T('the copied link is a brief link to the same city: ' + copied));
    assert.deepEqual(page.externalRequests || [], [], T('nothing was sent anywhere'));
    await inp.click(page, '#brief-card [data-act="close"]');
    await page.waitFor(`!document.getElementById('brief-card')`, { timeout: 8000 });

    // ---------- a person focused: no link is offered, and nothing copied ever names the person ----------
    // a home of one's own first, so this is a real briefing of one person (not a friend's shared place)
    await page.eval(`__wse.pins.setHome({ ...__wse.pins.home(), id: 5368361, name: 'Los Angeles', lat: 34.05, lon: -118.24, admin: 'CA', cc: 'US' })`);
    await page.waitFor(`!__wse.pins.homeIsDefault()`, { timeout: 8000 });
    await page.eval(`__wse.pins.add({ kind: 'person', name: ${JSON.stringify(NAME)}, city: { ...__wse.pins.home(), ...${JSON.stringify(PORTLAND)} } })`);
    await page.waitFor(`(__wse.store.get().focus || {}).kind === 'person'`, { timeout: 20000 }).catch(() => {});
    const pid = await page.eval(`__wse.pins.all().find((p) => p.name === ${JSON.stringify(NAME)}).id`);
    await page.eval(`__wse.store.set({ focus: __wse.pins.focusOf(${JSON.stringify(pid)}) })`);
    await page.waitFor(`(__wse.store.get().focus || {}).kind === 'person'`, { timeout: 8000 });
    await sleep(600);
    await page.eval(`__wse.ui.brief.open()`);
    await page.waitFor(`__wse.ui.brief.player() && __wse.ui.brief.player().state() === 'ended'`, { timeout: 90000 });
    const psc = await page.eval(`__wse.ui.brief.script()`);
    assert.ok(psc.solo === true && psc.beats[0].title.includes(NAME), T('a one-person briefing, titled with the name: ' + psc.beats[0].title));
    assert.equal(await page.eval(`!!document.querySelector('#brief-card [data-act="link"]:not([hidden])')`), false, T('a person briefing offers no link'));
    assert.ok(!/zzyx|testperson/i.test(await page.eval('location.hash')), T('the address never carries the name'));
    const L = await page.eval(`(async () => (await import(new URL('js/links.js', document.baseURI).href)).formatHash(__wse.store.get(), { brief: true }))()`);
    assert.ok(!/zzyx|testperson|pin|-brief$/i.test(L), T('a person focus never gives a brief link or a name: ' + L));
    await inp.click(page, '#brief-card [data-act="close"]');
    await page.waitFor(`!document.getElementById('brief-card')`, { timeout: 8000 });

    // ---------- a trip focused: its link names the city alone, never the trip ----------
    const LABEL = 'Zzyx surprise party';
    const tid = await page.eval(`(() => { const d = new Date(__wse.data.validTime(24).getTime()), p = (n) => String(n).padStart(2, '0'), iso = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
      __wse.pins.addTrip({ label: ${JSON.stringify(LABEL)}, city: { ...__wse.pins.home(), ...${JSON.stringify(PORTLAND)} }, start: iso, end: iso });
      return __wse.pins.trips().find((t) => t.label === ${JSON.stringify(LABEL)}).id; })()`);
    await page.eval(`__wse.store.set({ focus: __wse.pins.focusOf(${JSON.stringify(tid)}) })`);
    const TL = await page.eval(`(async () => (await import(new URL('js/links.js', document.baseURI).href)).formatHash(__wse.store.get(), { brief: true }))()`);
    assert.match(TL, /^#[a-z]{2}-[a-z0-9]+-\d{10}-c5746545-brief$/, T('a focused trip gives a brief link to its city, with no word of the trip: ' + TL));

    // ---------- the start card keeps its words true to the focus, and Escape is 'Not now' ----------
    await open(page, baseUrl, vp, hash);
    await page.waitFor(`!!document.getElementById('brief-start')`, { timeout: 20000 });
    await page.eval(`__wse.store.set({ focus: { kind: 'place', placeRef: 'c2988507', lat: 48.8534, lon: 2.3488, label: 'Paris' } })`);
    await page.waitFor(`/^Paris · a \\d+-second briefing$/.test(document.querySelector('#brief-start .brief-start-title').textContent)`, { timeout: 15000 });
    assert.equal(await page.eval(`document.getElementById(document.getElementById('brief-start').getAttribute('aria-labelledby')).textContent`), await page.eval(`document.querySelector('.brief-start-title').textContent`), T('the card is named by its title'));
    // a menu open above the card has the first Escape
    await press(page, vp, vp.phone ? '#btn-more' : '#btn-display');
    await page.waitFor(`!document.getElementById('display-menu').hidden`, { timeout: 5000 });
    await inp.key(page, null, 'Escape');
    await page.waitFor(`document.getElementById('display-menu').hidden`, { timeout: 5000 });
    assert.ok(await page.eval(`!!document.getElementById('brief-start')`), T('Escape closes the menu above the start card, not the card'));
    await inp.key(page, null, 'Escape');
    await page.waitFor(`!document.getElementById('brief-start')`, { timeout: 5000 });
    assert.equal(await page.eval(`!!__wse.ui.brief.isOpen()`), false, T('Escape closes the start card and plays nothing'));

    // ---------- a briefing opened past the card takes its place ----------
    await open(page, baseUrl, vp, hash);
    await page.waitFor(`!!document.getElementById('brief-start')`, { timeout: 20000 });
    await page.eval(`__wse.ui.brief.open()`);
    await page.waitFor(`!!document.getElementById('brief-card')`, { timeout: 20000 });
    assert.equal(await page.eval(`!!document.getElementById('brief-start')`), false, T('the start card is gone once a briefing is open'));
    await page.eval(`__wse.ui.brief.close()`);

    // ---------- a link whose time is not in the run: the notice, and the start card still offers the briefing ----------
    const off = hash.replace(/-\d{10}-/, '-2020010112-');
    await open(page, baseUrl, vp, off, !vp.phone);
    await page.waitFor(`!!document.getElementById('brief-start')`, { timeout: 20000 });
    await page.waitFor(`/That moment is not in this forecast/.test((document.getElementById('share-notice') || {}).textContent || '')`, { timeout: 8000 });
    if (!vp.phone) {
      // reduced motion: Play opens the first beat, paused
      await pressPlay(page, vp);
      try { await page.waitFor(`__wse.ui.brief.player() && __wse.ui.brief.player().state() === 'paused'`, { timeout: 30000 }); }
      catch (e) { throw new Error(T('reduced motion: the first beat did not open paused: ' + JSON.stringify(await page.eval(`(() => { const p = __wse.ui.brief.player(); return { open: __wse.ui.brief.isOpen(), start: !!document.getElementById('brief-start'), state: p && p.state(), index: p && p.index(), app: document.getElementById('app').hasAttribute('data-brief'), sheet: !!document.querySelector('.wse-sheet-root'), modal: !!document.querySelector('.modal-scrim'), layers: !!(document.getElementById('layers-panel') && !document.getElementById('layers-panel').hidden) }; })()`)))); }
      assert.equal(await page.eval(`__wse.ui.brief.player().index()`), 0, T('reduced motion: the first beat, paused'));
      await inp.click(page, '#brief-card [data-act="close"]');
    } else {
      await pressPlay(page, vp, '#brief-start [data-act="dismiss"]');
      assert.equal(await page.eval(`!!document.getElementById('brief-start') || __wse.ui.brief.isOpen()`), false, T('Not now closes the start card and plays nothing'));
    }
    assert.deepEqual(page.errors(), [], T('no console errors: ' + JSON.stringify(page.errors())));
  };
  const br2 = await Browser.launch({ baseUrl });
  try {
    const desk = await br2.newPage();
    const res = await Promise.allSettled([oneViewport(page, VPS[0]), oneViewport(desk, VPS[1])]);
    res.forEach((r, i) => { if (r.status === 'rejected') console.error('[S-BRIEF-LINK]', VPS[i].name, String(r.reason && r.reason.message || r.reason).split('\n')[0]); });
    const bad = res.filter((r) => r.status === 'rejected').map((r) => r.reason);
    if (bad.length) { const e = bad[0]; if (bad.length > 1) e.message = bad.map((x) => String(x && x.message || x).split('\n')[0]).join(' AND '); throw e; }
  } finally { await br2.close(); }
}
