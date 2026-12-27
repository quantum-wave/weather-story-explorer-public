// S-SHELL (W3-04, Josh points 4, 5, 14): the shell as a person meets it. Design spec 3.1, 10 and 11.1; ground rules 14.1 and 14.3.
//   hooks     the section 15 shell hooks exist, #btn-theme is gone, #run-label and #sample-badge are replaced by #data-chip
//   header    one 44 px row at 390, 900 and 1440 px; the phone shows a button labelled "More"
//   chip      one line, nowrap, scrollWidth <= clientWidth, no Z time suffix, in all five data states, at 390 and 320 px; the tail (age,
//             stale, 'not a forecast', 'not live') stays whole and every visible piece is a whole word (nothing cut with an ellipsis)
//   legend    on a static first load at peek, and after a peek re-measure, the DOM legend (#map-legend) is inside the visible chart
//             and nothing covers it (point 13): checked with elementFromPoint at its centre and corners
//   share     at 390 x 844 the chart not covered by header, sheet, timeline, tools, legend or toast is >= 44% at peek and
//             >= 35% at half; peek is at most 300 px on a run without temperatures and holds the longest sentence whole; half puts the sheet top at
//             HALF_TOP_DEFAULT (spec 54%; the conflict and its measured trade-off are printed every run); bounding boxes are printed
//   rest      a live run on short phones (375 x 553, 390 x 664, 375 x 667, 320 x 568, 320 x 454) and at 390 x 844: the resting sheet is the
//             fullest of its three steps that leaves 150 px of chart, the focused place is in it, Play is whole, half opens 48 px or is no snap
//   zones     15 days on the phone, scrolled sideways: the row of a zone's words, the sheet and the map's room keep their size
//   load      on a slow link the sheet never drops below its first height by more than it ends below it, and "Show more" stands clear of the bars
//   drag      the sheet moves from its handle and from a body scrolled to the top, never from a scrolled body, never from a horizontal
//             swipe, even mid-gesture (real touch). Peek and full are reached by real taps on the handle, half by its arrow keys, not by store.set
//   text      every control in the header, map tools and Display menu has visible text (exceptions listed below)
//   display   Theme / Chart / Units / Time as text items; Auto follows the system; choices persist across a reload
//   mono      no monospace outside #debug (header, map tools, panel, menu, timeline)
//   stage     light theme: hairline and shadow on the chart stage; dark: rounded inset (desktop)
// Failures are collected so one run prints every number; the check fails if any section failed.
import path from 'node:path';
import * as inp from '../lib/input.mjs';
import { Browser } from '../lib/cdp.mjs';
import { startServer, DEFAULT_DATA } from '../lib/server.mjs';
import { makeLiveLike } from '../lib/livelike.mjs';
import { peekRows, PEEK_ROWS, PEEK_ROWS_SLACK } from '../lib/peekrows.mjs';
import { artifactTmp } from '../lib/artifacts.mjs';
import { MEASURE, toolsRowProblems, PHONE_WIDTHS, DESKTOP_WIDTHS } from '../lib/toolsrow.mjs';

export const id = 'S-SHELL';
export const freshProfile = true;
export const timeoutMs = 300000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOOKS = ['app', 'topbar', 'stage', 'map', 'map-tools', 'view-switch', 'btn-layers', 'layers-panel', 'legend', 'map-status', 'timeline', 'home', 'sheet-handle', 'focus-card', 'home-body', 'toasts', 'live', 'data-chip', 'btn-more', 'btn-display', 'btn-reset', 'btn-expand', 'divider'];
// The listed exceptions to "no icon-only control" (design spec 3.1): the sheet's close and the timeline's play and step glyphs.
// The sheet handle is a drag grabber, not an icon control; it is listed here so the exception is visible and counted.
const ICON_EXCEPTIONS = ['.wse-sheet-close', '.tl-btn', '#sheet-handle'];

async function open(page, baseUrl, { w, h, mobile, scheme = 'dark' }) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: !!mobile, maxTouchPoints: 5 });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  await page.goto(baseUrl);
  await page.waitFor('window.__wse && window.__wse.ready === true && window.__wse.storyReady === true', { timeout: 30000 });
  await page.eval(`(async () => { (await import(new URL('js/time/clock.js', document.baseURI).href)).pause(); })()`);
  await sleep(500);
}

/** Area of `canvas` not covered by any of `rects` (all {x,y,w,h}), as a fraction of `viewArea`. Pixel grid, 1 CSS px. */
export function unobstructed(canvas, rects, viewArea) {
  const x0 = Math.max(0, Math.round(canvas.x)), y0 = Math.max(0, Math.round(canvas.y));
  const x1 = Math.round(canvas.x + canvas.w), y1 = Math.round(canvas.y + canvas.h);
  const W = x1 - x0, H = y1 - y0;
  if (W <= 0 || H <= 0) return 0;
  const grid = new Uint8Array(W * H);
  for (const r of rects) {
    const a = Math.max(x0, Math.round(r.x)), b = Math.min(x1, Math.round(r.x + r.w));
    const c = Math.max(y0, Math.round(r.y)), d = Math.min(y1, Math.round(r.y + r.h));
    for (let y = c; y < d; y++) grid.fill(1, (y - y0) * W + (a - x0), (y - y0) * W + (b - x0));
  }
  let free = 0;
  for (let i = 0; i < grid.length; i++) if (!grid[i]) free++;
  return free / viewArea;
}

const GEOMETRY = `(() => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const vis = (el) => { if (!el || el.hidden) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0; };
  const out = {}; const names = {};
  const put = (name, el) => { if (vis(el)) { out[name] = box(el); } };
  put('header', document.getElementById('topbar')); put('sheet', document.getElementById('home')); put('timeline', document.getElementById('timeline'));
  const extra = [];
  for (const el of document.querySelectorAll('#map-tools > *, #map-tools .tools-end > *, #layers-panel, #toasts > *, #map-status')) if (vis(el) && !(el.id === 'map-status' && !el.textContent.trim())) extra.push({ sel: el.id ? '#' + el.id : el.className || el.tagName, ...box(el) });
    return { vw: innerWidth, vh: innerHeight, canvas: box(document.getElementById('map')), blocks: out, extra, sheetVar: getComputedStyle(document.getElementById('app')).getPropertyValue('--sheet-h') };
})()`;

// ---- chart share, measured (design spec 11.1). Every rectangle is a real bounding box; nothing is substituted. ----
// Spec heights of the phone timeline (7.1, 11.1): 56 px at peek, 72 px at half. The timeline's measured height must equal them.
const TL_SPEC = { peek: 56, half: 72 };
// The two half-snap numbers of spec 11.1 conflict: with the sheet top at 54%, the 44 px tools row and the always-visible legend
// (Josh point 13), the chart is at most about 32% (35.6% with no legend at all), so 35% cannot hold at 54%. The chart share is the
// guarantee (11.1: "the chart keeps a guaranteed share"; default 39: "the map is the product"), so it stays at 35% and the sheet
// top moves instead: HALF_TOP_DEFAULT is a reversible default taken overnight (W3-04 rescue, 2026-11-19) for Josh to overturn.
// Every run measures and prints the share at the spec's 54% too, so the trade-off is visible. If Josh keeps 54% instead, set
// HALF_DECISION to { share, ref } (the share he accepts and his decision's reference) and HALF_TOP_DEFAULT.top back to 0.54.
const HALF_TOP_DEFAULT = { top: 0.58, spec: 0.54, ref: 'W3-04 rescue default 2026-11-19 (spec 11.1 conflict), for Josh to overturn' };
const HALF_DECISION = null;
// At rest the sheet holds the week and Play (Josh's pick of 2026-12-26), 297 px of 844: the chart keeps 45.2% (measured with the legend, the
// tools and the 56 px timeline taken off; 44.5% with Reset shown). 44% is that number less a pixel or two of height.
const TARGET = { peek: 0.44, half: HALF_DECISION?.share ?? 0.35 };
// Peek contents: the place and its date, the sentence in at most 60 px, the week in seven columns, Play. 297 px drawn without temperatures;
// S-HOME holds a live run, whose columns also carry them, to 350.
const PEEK_SAY = 60, PEEK_MAX = 300;
// A story sentence of the longest kind (W2-06 caps summaries at 110 characters): at 390 px it takes a smaller type step (home.css, ui/typefit.js)
// and stays whole; the probe reads the computed size and line height and prints them.
const LONG_SENTENCE = 'Dry through Saturday under a ridge; rain likely from Sunday as a trough approaches. Fairly sure of the timing.';
const LEGEND_ROW = 36; // the spec's collapsed phone legend (5.1, 11.1): one 36 px row over the chart (reported for comparison)
// The legend is the DOM card #map-legend (ui/maplegend.js, W3-11). Point 13: it is always visible. It is read as a person sees it:
// its box lies inside the visible chart (below the map tools, above the timeline and the sheet), and the element on top at its
// centre and at four points just inside its corners is the legend itself (nothing covers it). Its box is subtracted from the share.
const LEGEND_SEEN = `(() => {
  const L = document.getElementById('map-legend'); if (!L) return { found: false };
  const r = L.getBoundingClientRect(), cs = getComputedStyle(L);
  const vis = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return b.width > 1 && b.height > 1 && getComputedStyle(el).visibility !== 'hidden' ? b : null; };
  const m = document.getElementById('map').getBoundingClientRect();
  const tools = [...document.querySelectorAll('#map-tools > *, #map-tools .tools-end > *')].map(vis).filter(Boolean);
  const tl = vis(document.getElementById('timeline')), sh = vis(document.getElementById('home'));
  const floor = Math.min(tl ? tl.top : innerHeight, sh && innerWidth < 900 ? sh.top : innerHeight, m.bottom);
  const ceil = Math.max(m.top, ...tools.map((b) => b.bottom));
  const pts = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 8, r.top + 8], [r.right - 8, r.top + 8], [r.left + 8, r.bottom - 8], [r.right - 8, r.bottom - 8]];
  const onTop = pts.filter(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && L.contains(e); }).length;
  return { found: true, shown: r.width > 40 && r.height > 10 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0,
    box: { x: r.left, y: r.top, w: r.width, h: r.height }, onTop, probes: pts.length, floor, ceil };
})()`;
/** Verdict on a LEGEND_SEEN reading: seen, and why not when it is not. */
function legendVerdict(d) {
  if (!d || !d.found) return { drawn: false, why: 'there is no #map-legend' };
  if (!d.shown) return { drawn: false, why: `the legend is not shown (${JSON.stringify(d.box)})` };
  if (d.box.y < d.ceil - 0.5 || d.box.y + d.box.h > d.floor + 0.5) return { drawn: false, why: `the legend's place ${d.box.y.toFixed(0)}..${(d.box.y + d.box.h).toFixed(0)} is outside the visible chart ${d.ceil.toFixed(0)}..${d.floor.toFixed(0)}` };
  if (d.onTop < d.probes) return { drawn: false, why: `something covers the legend: ${d.onTop} of ${d.probes} probe points are on it` };
  return { drawn: true, why: '' };
}
async function chartShare(page, snap) {
  const g = await page.eval(GEOMETRY);
  const reading = await page.eval(LEGEND_SEEN), drawn = legendVerdict(reading);
  const legend = drawn.drawn ? reading.box : null; // a legend that is not on screen is not subtracted (no phantom box)
  const rects = [...Object.values(g.blocks), ...g.extra, ...(legend ? [legend] : [])];
  const tl = g.blocks.timeline, sh = g.blocks.sheet;
  const area = g.vw * g.vh;
  const share = unobstructed(g.canvas, rects, area);
  const without = unobstructed(g.canvas, rects.filter((r) => r !== legend), area);
  // the same screen with the legend as the spec's wireframe draws it: one 36 px row across the chart, above the timeline (for comparison)
  const floor = Math.min(tl ? tl.y : g.vh, sh ? sh.y : g.vh);
  const specRow = { x: 16, y: floor - LEGEND_ROW - 8, w: g.vw - 32, h: LEGEND_ROW };
  const withSpecLegend = unobstructed(g.canvas, [...rects.filter((r) => r !== legend), specRow], area);
  return { share, without, withSpecLegend, g, legend, legendKind: 'DOM', legendDrawn: drawn.drawn, legendWhy: drawn.why, reading, tlH: tl?.h ?? 0 };
}
// One reported line and one verdict per snap: 'pass' | 'fail'. The legend has landed (W3-11), so the real number alone decides.
function judge(snap, c) {
  const want = TARGET[snap];
  if (!c.legendDrawn) return { v: 'fail', why: `the legend is not on screen (Josh point 13): ${c.legendWhy}` };
  if (c.share >= want) return { v: 'pass', why: '' };
  if (Math.abs(c.tlH - TL_SPEC[snap]) > 1) return { v: 'fail', why: `timeline is ${c.tlH.toFixed(1)} px, spec ${TL_SPEC[snap]} px` };
  return { v: 'fail', why: `below target ${Math.round(want * 100)}%` };
}

async function sweepTools(page, widths, mobile, h, check, note) {
  for (const w of widths) {
    await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile }); await sleep(400);
    for (const withReset of [false, true]) {
      await page.eval(`document.getElementById('btn-reset').hidden = ${!withReset}`); await sleep(150);
      const label = `map tools @${w}${withReset ? ' with Reset' : ''}`;
      const problems = toolsRowProblems(await page.eval(MEASURE), label);
      note(`${label}: ${problems.length ? problems.join('; ') : 'one row, 4 px to spare on every fit'}`);
      for (const bad of problems) check(false, bad);
    }
  }
  await page.eval(`document.getElementById('btn-reset').hidden = true`);
}

// ---- the resting sheet on a live run ----
const OPEN_MIN = 150, STEPS = ['all', 'days', 'play'];
// the step each screen rests on, for this run: its week has temperatures, rain and how sure
const REST = [[390, 844, 'all'], [375, 667, 'days|all'], [390, 664, 'days'], [375, 553, 'play'], [320, 568, 'play'], [320, 454, 'play']];
const REST_LOOK = `(() => {
  const box = (e) => { if (!e || !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const card = document.getElementById('focus-card'), app = document.getElementById('app'), sheet = box(document.getElementById('home')), play = document.getElementById('brief-pill'), pb = box(play);
  const tools = Math.max(...[...document.querySelectorAll('#map-tools button')].filter((b) => b.id !== 'btn-reset').map(box).filter(Boolean).map((b) => b.b)), lg = box(document.getElementById('map-legend'));
  const at = pb && document.elementFromPoint((pb.l + pb.r) / 2, (pb.t + pb.b) / 2), was = card.dataset.rest, tall = {};
  for (const s of ${JSON.stringify(STEPS)}) { card.dataset.rest = s; tall[s] = card.offsetHeight; } card.dataset.rest = was;
  const m = document.getElementById('map').getBoundingClientRect(), f = __wse.store.get().focus, p = f && __wse.renderer.project([f.lon, f.lat]);
  const inScroller = (e) => { const w = e.closest('.strip-wrap'); return !!w && w.scrollWidth > w.clientWidth; };
  const off = [...document.querySelectorAll('#home button, #home a, #home input, #home textarea, #home summary, #timeline button')].filter((e) => !e.closest('[inert]') && !e.disabled && box(e)).map((e) => [e.id || e.className, box(e), inScroller(e)])
    .filter(([, b, sc]) => b.t < 0 || b.b > innerHeight + .5 || (!sc && (b.l < -.5 || b.r > innerWidth + .5))).map(([n, b]) => n + ' ' + Math.round(b.t) + '..' + Math.round(b.b));
  const on = (q) => [...card.querySelectorAll(q)].filter((e) => box(e)).length;
  const home = document.getElementById('home'); play?.scrollIntoView({ block: 'center' }); const pushed = home.scrollTop; home.scrollTop = 0;
  return { pushed, snap: app.dataset.snap, step: was, tall, cardH: card.offsetHeight, sheet, tools, legend: lg, open: lg ? lg.t - tools : 0, place: p && { x: m.left + p[0], y: m.top + p[1] }, label: f && f.label,
    play: pb && { ...pb, top: !!at && play.contains(at), whole: play.scrollWidth <= play.clientWidth && play.scrollHeight <= play.clientHeight, text: play.textContent }, off, vh: innerHeight, vw: innerWidth,
    days: on('.strip-day'), dates: on('.dt-date'), icons: on('.dt-icon'), rain: on('.dt-rain'), sure: on('.dt-sure'), temps: on('.dt-hi, .dt-lo') };
})()`;

async function restChecks({ baseUrl, b, check, note }) {
  const page = await b.newPage(); page.baseUrl = baseUrl;
  for (const [w, h, want] of REST) {
    await open(page, baseUrl, { w, h, mobile: true, scheme: 'light' }); await sleep(900);
    if (w === 390 && h === 844) await page.eval(`(() => { const c = __wse.pins.home(); __wse.pins.add({ kind: 'person', name: 'Theo', city: { ...c, id: 5809844, name: 'Seattle', lat: 47.61, lon: -122.33, admin: 'WA', cc: 'US' } }); })()`);
    const judgeRest = (r, at) => {
      note(`rest ${at}: step ${r.step}, sheet ${r.sheet.h.toFixed(0)} px, open map ${r.open.toFixed(0)} px, ${r.label} at ${r.place && r.place.y.toFixed(0)} in ${r.tools.toFixed(0)}..${r.legend && r.legend.t.toFixed(0)}, Play ${r.play && `${r.play.t.toFixed(0)}..${r.play.b.toFixed(0)} "${r.play.text}"`}`);
      check(r.snap === 'peek' && r.legend, `rest ${at}: the sheet rests and the legend is on screen (${r.snap})`);
      // what each step would leave open, from its own measured height
      const fits = STEPS.find((s) => r.open + r.cardH - r.tall[s] >= OPEN_MIN) || 'play';
      check(r.step === fits, `rest ${at}: rests on "${r.step}", but "${fits}" is the fullest step that leaves ${OPEN_MIN} px of map (${JSON.stringify(r.tall)}, open ${r.open.toFixed(0)})`);
      check(r.open >= OPEN_MIN || r.step === 'play', `rest ${at}: ${r.open.toFixed(0)} px of open map, want ${OPEN_MIN}`);
      check(r.open >= 50, `rest ${at}: ${r.open.toFixed(0)} px of open map even at the smallest step`);
      check(r.place && r.place.x >= 6 && r.place.x <= r.vw - 6 && r.place.y >= r.tools + 6 && r.place.y <= r.legend.t - 6, `rest ${at}: ${r.label} is not in the open map (${JSON.stringify(r.place)}, ${r.tools}..${r.legend && r.legend.t})`);
      check(r.play && r.play.top && r.play.whole && r.play.h >= 44 && r.play.t >= r.sheet.t && r.play.b <= r.vh && r.play.l >= 0 && r.play.r <= r.vw, `rest ${at}: Play is not whole, on top and on screen (${JSON.stringify(r.play)})`);
      check(r.off.length === 0, `rest ${at}: a control is off screen: ${r.off.join(', ')}`);
      check(r.pushed === 0, `rest ${at}: bringing Play into view scrolls the sheet's own frame by ${r.pushed} px`);
      const shown = [r.days, r.dates, r.icons, r.rain, r.sure].map((n) => n > 0);
      check(r.step === 'play' ? r.days === 0 : shown.every(Boolean), `rest ${at}: the days, their dates, icons, rain and how sure show together or not at all (${shown})`);
      check((r.temps > 0) === (r.step === 'all'), `rest ${at}: temperatures show on the full step only (${r.temps})`);
    };
    const r = await page.eval(REST_LOOK), at = `${w} x ${h}`;
    judgeRest(r, at);
    check(want.split('|').includes(r.step), `rest ${at}: step "${r.step}", want "${want}"`);
    // another place on the map: its own sentence and week, the same rules
    await page.eval(`(async () => { const p = __wse.pins.all()[0], ui = __wse.ui.home; await ui.focusPlace({ key: 'pin:' + p.id, kind: 'person', id: p.id, city: p.city, lat: p.city.lat, lon: p.city.lon, label: 'Seattle, WA', title: 'Theo', pin: p }); })()`); await sleep(1500);
    const o = await page.eval(REST_LOOK); check(/Seattle/.test(o.label), `rest ${at}: Seattle is focused (${o.label})`); judgeRest(o, at + ' Seattle');
    await page.eval(`__wse.ui.home.focusPlace(__wse.ui.home.homePlace())`); await sleep(1200);
    // up one step: half opens at least 48 px over the resting sheet with the legend whole, or the step goes to full
    const h0 = (await page.eval(REST_LOOK)).sheet.h;
    await page.eval(`document.getElementById('sheet-handle').focus()`); await inp.key(page, null, 'ArrowUp'); await sleep(600);
    const u = await page.eval(REST_LOOK);
    check(u.snap === 'full' || (u.snap === 'half' && u.sheet.h >= h0 + 47 && u.legend && u.legend.h >= 35 && u.legend.t >= u.tools - .5), `rest ${at}: one step up opens ${(u.sheet.h - h0).toFixed(0)} px (${u.snap}), legend ${JSON.stringify(u.legend)} under tools ${u.tools}`);
    await inp.key(page, null, 'ArrowDown'); await sleep(600);
    const d = await page.eval(REST_LOOK); check(d.snap === 'peek' && Math.abs(d.sheet.h - h0) < 1, `rest ${at}: one step down goes back to rest (${d.snap}, ${d.sheet.h} against ${h0})`);
  }
  // the smallest phone has no half: a day tapped in the open panel moves the map and leaves the panel open
  await page.eval(`document.getElementById('sheet-handle').focus()`); await inp.key(page, null, 'ArrowUp'); await sleep(700);
  await page.eval(`document.querySelector('#sec-week .strip-day[data-day="2"]').scrollIntoView({ block: 'center' })`); await sleep(300);
  const tap0 = await page.eval('__wse.store.get().t'); await inp.tap(page, '#sec-week .strip-day[data-day="2"]'); await sleep(1200);
  const tapped = await page.eval(`({ snap: document.getElementById('app').dataset.snap, store: __wse.store.get().sheet, inert: document.getElementById('home-body').inert, t: __wse.store.get().t })`);
  check(tapped.snap === 'full' && tapped.store === 'full' && !tapped.inert && tapped.t !== tap0, `320 x 454: a day tapped in the open panel must keep it open and move the map (${JSON.stringify(tapped)}, was ${tap0})`);
  await page.eval(`document.getElementById('sheet-handle').focus()`); await inp.key(page, null, 'ArrowDown'); await sleep(600);
  // a window that shrinks under an open panel (a keyboard, split screen) leaves it open and the field in it focused, and the store names the same stop
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(900);
  await page.eval(`document.getElementById('sheet-handle').focus()`); await inp.key(page, null, 'ArrowUp'); await sleep(700);
  await page.eval(`document.querySelector('#quickadd-host textarea').focus()`); await sleep(300);
  for (const [h, want] of [[844, 'half'], [500, 'half'], [400, 'full'], [844, 'full']]) {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: h, deviceScaleFactor: 2, mobile: true }); await sleep(900);
    const k = await page.eval(`({ snap: document.getElementById('app').dataset.snap, store: __wse.store.get().sheet, inert: document.getElementById('home-body').inert, field: document.activeElement.tagName })`);
    check(k.snap === want && k.store === want && !k.inert && k.field === 'TEXTAREA', `390 x ${h}: a panel open with its field focused, want "${want}" and the field: ${JSON.stringify(k)}`);
  }
  await page.eval(`__wse.ui.layout ? __wse.ui.layout.setSnap('peek') : __wse.store.set({ sheet: 'peek' })`); await sleep(700);
  await page.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 454, deviceScaleFactor: 2, mobile: true }); await sleep(900);
  // a phone turned from short to tall and back takes the step of the size it has
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(900);
  check((await page.eval(REST_LOOK)).step === 'all', 'rest: a window made taller shows the whole week again');

  // 15 days: the zones' words come and go as the table scrolls, and nothing else moves
  await page.eval(`(() => { window.__pads = []; const r = __wse.renderer, f = r.setPadding.bind(r); r.setPadding = (p) => { window.__pads.push(JSON.stringify(p)); return f(p); }; __wse.store.set({ range: 15 }); })()`);
  await page.waitFor(`document.querySelectorAll('#focus-card .strip-day').length > 10`, { timeout: 8000 }); await sleep(900); await page.eval('window.__pads.length = 0');
  const seen = [];
  for (const x of [0, 60, 120, 180, 240, 300, 360, 420, 9999]) {
    await page.eval(`(() => { const w = document.querySelector('#focus-card .strip-wrap'); w.style.scrollSnapType = 'none'; w.scrollLeft = ${x}; })()`); await sleep(500);
    seen.push(await page.eval(`(() => { const c = document.getElementById('focus-card'), t = c.querySelector('.strip-day').getBoundingClientRect(); return { sheet: Math.round(document.getElementById('home').getBoundingClientRect().height), row: Math.round(t.top - c.querySelector('.strip-wrap').getBoundingClientRect().top), day: Math.round(t.height), words: [...c.querySelectorAll('.dt-band-text')].filter((e) => getComputedStyle(e).visibility !== 'hidden').map((e) => e.textContent).join('+') }; })()`));
  }
  const pads = await page.eval('[...new Set(window.__pads)]');
  note('zones: ' + seen.map((s) => `${s.sheet}/${s.row}/"${s.words}"`).join(' ') + `; map room ${pads.join(' ') || 'untouched'}`);
  check(new Set(seen.map((s) => s.words)).size >= 2, `zones: the words come and go in this walk (${seen.map((s) => s.words)})`);
  check(new Set(seen.map((s) => `${s.sheet}|${s.row}|${s.day}`)).size === 1 && pads.length <= 1, `zones: the sheet, the zone row or the map's room changes as the days scroll: ${JSON.stringify(seen)} ${pads}`);
  await page.close();

  // a slow link: the sheet's height and the bars under "Show more", frame by frame from the first paint
  for (const [w, h] of [[390, 844], [375, 553]]) {
    const p = await b.newPage(); p.baseUrl = baseUrl;
    await p.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
    await p.send('Network.enable'); await p.send('Network.emulateNetworkConditions', { offline: false, latency: 120, downloadThroughput: 700e3, uploadThroughput: 190e3 });
    await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__load = { hs: [], over: [], empty: 0 }; (() => { const f = () => { const e = document.getElementById('home'); if (e && e.getClientRects().length) { const L = document.querySelector('#sheet-handle .sh-label').getBoundingClientRect();
      const x = Math.round(innerHeight - e.getBoundingClientRect().top); if (__load.hs.at(-1) !== x) __load.hs.push(x);
      for (const k of document.querySelectorAll('#home .skeleton')) { const r = k.getBoundingClientRect(); if (r.width && L.width && r.left < L.right - 1 && r.right > L.left + 1 && r.top < L.bottom - 1 && r.bottom > L.top + 1 && __load.over.length < 3) __load.over.push([Math.round(performance.now()), k.parentElement.className, Math.round(r.top), Math.round(L.bottom)]); } }
      requestAnimationFrame(f); }; requestAnimationFrame(f); })();` });
    await p.goto(baseUrl); await p.waitFor('window.__wse && window.__wse.storyReady === true', { timeout: 60000 }); await sleep(1500);
    const l = await p.eval('window.__load'), first = l.hs[0], last = l.hs.at(-1), low = Math.min(...l.hs);
    note(`load ${w} x ${h}: the sheet's heights ${l.hs.slice(0, 14).join(' ')}${l.hs.length > 14 ? ' ...' : ''} to ${last}`);
    check(low >= Math.min(first, last) - 1, `load ${w} x ${h}: the sheet drops to ${low} px between its first ${first} and its last ${last}`);
    check(Math.abs(first - last) <= 60, `load ${w} x ${h}: the first sheet is ${first} px and the last ${last}`);
    check(l.over.length === 0, `load ${w} x ${h}: "Show more" prints over a loading bar: ${JSON.stringify(l.over)}`);
    await p.close();
  }
}

export async function run({ page, baseUrl, assert, dataDir }) {
  const fails = [];
  const check = (cond, msg) => { if (!cond) fails.push(msg); return !!cond; };
  const note = (s) => console.log('  ' + s);
  const snapNow = () => page.eval(`document.getElementById('app').dataset.snap`);
  // Reach a snap point the way a person does: a tap on the handle opens the panel (full) and closes it (peek); the arrow keys step through half.
  const reach = async (want) => {
    for (let i = 0; i < 3 && (await snapNow()) !== want; i++) {
      if (want === 'half') { await page.eval(`document.getElementById('sheet-handle').focus()`); await inp.key(page, null, (await snapNow()) === 'peek' ? 'ArrowUp' : 'ArrowDown'); }
      else await inp.tap(page, '#sheet-handle');
      await sleep(550);
    }
    await sleep(300);
    check((await snapNow()) === want, `could not reach ${want} from the handle, at ${await snapNow()}`);
  };

  // ================= the legend on a static first load, at peek (Josh point 13, spec 5.1) =================
  // No tap, no clock pause, no store change after boot: what a person sees when the page has loaded and they have not touched it.
  // The sheet settles to its content-driven peek a frame or more after the first draws, so a legend placed before that sits under
  // the timeline unless the layout redraws once it has settled. Three loads (the race was intermittent before the fix).
  for (const scheme of ['light', 'dark', 'light']) {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
    await page.goto(baseUrl);
    await page.waitFor('window.__wse && window.__wse.ready === true && window.__wse.storyReady === true', { timeout: 30000 });
    await sleep(1500);
    const d = await page.eval(LEGEND_SEEN), v = legendVerdict(d);
    note(`static first load (${scheme}) at ${await snapNow()}: legend ${d.box ? `${d.box.w.toFixed(0)}x${d.box.h.toFixed(0)}` : 'n/a'}, ${d.onTop}/${d.probes} probe points on it, at ${d.box ? `${d.box.y.toFixed(0)}..${(d.box.y + d.box.h).toFixed(0)}` : 'n/a'}, visible chart ${d.ceil.toFixed(0)}..${d.floor.toFixed(0)} -> ${v.drawn ? 'DRAWN' : 'NOT DRAWN: ' + v.why}`);
    check(v.drawn, `static first load (${scheme}): the legend is not drawn inside the visible chart at peek: ${v.why}`);
  }
  // The same race on demand: the focus card empties (the sheet drops to its handle) and refills (it rises to its peek). Each
  // change re-measures the peek and moves the timeline; once it has settled, the legend must be on screen.
  {
    await page.eval(`(() => { const c = document.getElementById('focus-card'); window.__card = [...c.childNodes]; c.replaceChildren(); })()`); await sleep(700);
    await page.eval(`(() => { document.getElementById('focus-card').replaceChildren(...window.__card); delete window.__card; })()`); await sleep(1200);
    const d = await page.eval(LEGEND_SEEN), v = legendVerdict(d);
    note(`peek re-measured (card emptied, then refilled): legend ${d.onTop}/${d.probes} probe points on it, at ${d.box ? `${d.box.y.toFixed(0)}..${(d.box.y + d.box.h).toFixed(0)}` : 'n/a'}, visible chart ${d.ceil.toFixed(0)}..${d.floor.toFixed(0)} -> ${v.drawn ? 'DRAWN' : 'NOT DRAWN: ' + v.why}`);
    check(v.drawn, `after a peek re-measure the legend is not drawn inside the visible chart: ${v.why}`);
  }

  // ================= phone, 390 x 844 =================
  await open(page, baseUrl, { w: 390, h: 844, mobile: true });

  // hooks
  const hooks = await page.eval(`${JSON.stringify(HOOKS)}.map((i) => [i, !!document.getElementById(i)])`);
  check(hooks.every(([, ok]) => ok), 'shell hooks missing: ' + hooks.filter(([, ok]) => !ok).map(([i]) => '#' + i).join(', '));
  check(await page.eval(`!document.getElementById('btn-theme') && !document.getElementById('run-label') && !document.getElementById('sample-badge')`), '#btn-theme, #run-label and #sample-badge must be gone');
  check(await page.eval(`!!document.querySelector('#map-tools .tools-end #btn-expand') && !!document.querySelector('#map-tools .tools-end #btn-reset')`), '#map-tools .tools-end must hold #btn-reset and #btn-expand');
  check(await page.eval(`document.getElementById('divider')?.getAttribute('role') === 'separator' && document.getElementById('divider').hidden`), '#divider must be a hidden role=separator');

  // header: one 44 px row, "More" on the phone
  const hdr = await page.eval(`(() => { const t = document.getElementById('topbar'); const r = t.getBoundingClientRect();
    const kids = [...t.querySelectorAll('*')].filter((e) => { const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return b.width > 0 && b.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; });
    const tops = kids.map((e) => e.getBoundingClientRect()); const more = document.getElementById('btn-more'); const mb = more && more.getBoundingClientRect();
    return { h: r.height, top: r.top, minTop: Math.min(...tops.map((b) => b.top)), maxBottom: Math.max(...tops.map((b) => b.bottom)), more: more ? { text: more.textContent.trim(), w: mb.width, h: mb.height } : null,
      display: !!(document.getElementById('btn-display') && document.getElementById('btn-display').getBoundingClientRect().width > 0), share: !!(document.getElementById('btn-share') && document.getElementById('btn-share').getBoundingClientRect().width > 0) }; })()`);
  note(`phone header: height ${hdr.h}, content ${hdr.minTop}..${hdr.maxBottom}, More ${JSON.stringify(hdr.more)}, Display visible ${hdr.display}, Share visible ${hdr.share}`);
  check(Math.abs(hdr.h - 44) < 0.5, `phone header height ${hdr.h}, want 44`);
  check(hdr.minTop >= hdr.top - 0.5 && hdr.maxBottom <= hdr.top + 44.5, `header content leaves the 44 px row: ${hdr.minTop}..${hdr.maxBottom}`);
  check(hdr.more && hdr.more.text === 'More' && hdr.more.w >= 44 && hdr.more.h >= 44, 'the phone header must show a button labelled More, at least 44 x 44: ' + JSON.stringify(hdr.more));
  check(!hdr.display && !hdr.share, 'on the phone Share and Display live inside More');

  // chart share at peek and half, with bounding boxes
  await reach('peek'); await sleep(400);
  const pk = await chartShare(page, 'peek');
  const peekH = pk.g.blocks.sheet?.h ?? 0;
  const report = (label, c, snap = label) => { const j = judge(snap, c); note(`${label}: chart share ${(c.share * 100).toFixed(1)}% (target ${Math.round(TARGET[snap] * 100)}%)  without the legend ${(c.without * 100).toFixed(1)}%  with the spec 36 px legend row ${(c.withSpecLegend * 100).toFixed(1)}%  legend ${c.legendKind} ${c.legend ? c.legend.w.toFixed(0) + 'x' + c.legend.h.toFixed(0) : 'n/a'}${c.reading ? ` seen ${c.legendDrawn} (${c.reading.onTop}/${c.reading.probes} probe points)` : ''}  timeline ${c.tlH.toFixed(1)} px (spec ${TL_SPEC[snap]})  header ${c.g.blocks.header?.h}  -> ${j.v.toUpperCase()}${j.why ? ': ' + j.why : ''}`); return j; };
  // The same snap after a real pan: Reset appears after any pan or zoom, so the share is measured with it on screen too (one
  // finger drags the map, then Reset is tapped, as a person would). The tools must stay one 44 px row with Reset in it.
  const shareWithReset = async (snap, base) => {
    // the finger lands on open chart: below the tools row, a third of the way down to the timeline (the canvas centre is under the timeline at half)
    const tl = base.g.blocks.timeline, sh = base.g.blocks.sheet, floor = Math.min(tl ? tl.y : base.g.vh, sh ? sh.y : base.g.vh);
    const from = { x: base.g.vw / 2 - 35, y: 100 + (floor - 100) / 3 };
    await inp.drag(page, from, { by: { dx: 70, dy: 0 }, touch: true }); await sleep(500);
    const shown = await page.eval(`(() => { const b = document.getElementById('btn-reset'); return !!b && !b.hidden && b.getBoundingClientRect().width > 0; })()`);
    check(shown, `${snap}: a one-finger pan of the map did not show Reset`);
    const c = await chartShare(page, snap);
    const row = await page.eval(`[...document.querySelectorAll('#map-tools button')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => { const r = b.getBoundingClientRect(); return { id: b.id || b.dataset.view, t: r.top, b: r.bottom }; })`);
    const span = Math.max(...row.map((r) => r.b)) - Math.min(...row.map((r) => r.t));
    report(snap + ' with Reset', c, snap);
    note(`   ${snap} with Reset: tools ${row.map((r) => `${r.id} ${r.t.toFixed(0)}-${r.b.toFixed(0)}`).join(', ')}; the row spans ${span.toFixed(1)} px; share ${(c.share * 100).toFixed(1)}% vs ${(base.share * 100).toFixed(1)}% without Reset`);
    check(row.some((r) => r.id === 'btn-reset'), `${snap} with Reset: Reset is not among the map tools`);
    // Reset sits just under the row on a phone narrower than 420 px, so the row is the same with and without it
    for (const bad of toolsRowProblems(await page.eval(MEASURE), `${snap} with Reset`)) check(false, bad);
    check(judge(snap, c).v !== 'fail', `chart share at ${snap} with Reset shown ${(c.share * 100).toFixed(1)}% < ${Math.round(TARGET[snap] * 100)}%`);
    // With four views the short names are always on (no room for the long ones), so Reset adds its own 44 px box to the row (about 0.7% of the screen) and nothing else.
    check(c.share >= base.share - 0.0085, `${snap}: showing Reset covers more chart (${(c.share * 100).toFixed(2)}% vs ${(base.share * 100).toFixed(2)}%)`);
    if (shown) { await inp.tap(page, '#btn-reset'); await sleep(500); }
    check(await page.eval(`document.getElementById('btn-reset').hidden`), `${snap}: Reset did not hide after it was tapped`);
    check((await snapNow()) === snap, `${snap}: panning the map and tapping Reset moved the sheet to ${await snapNow()}`);
    return c;
  };
  report('peek', pk);
  for (const [k, b] of Object.entries(pk.g.blocks)) note(`   ${k}: x ${b.x.toFixed(0)} y ${b.y.toFixed(0)} w ${b.w.toFixed(0)} h ${b.h.toFixed(0)}`);
  for (const b of pk.g.extra) note(`   ${b.sel}: x ${b.x.toFixed(0)} y ${b.y.toFixed(0)} w ${b.w.toFixed(0)} h ${b.h.toFixed(0)}`);
  check(Math.abs(pk.tlH - TL_SPEC.peek) <= 1, `peek: measured timeline ${pk.tlH.toFixed(1)} px, spec ${TL_SPEC.peek} px`);
  check(judge('peek', pk).v !== 'fail', `chart share at peek ${(pk.share * 100).toFixed(1)}% < ${TARGET.peek * 100}% (measured boxes, no substitution)`);
  // a live run's columns show more rows than a recorded week's (the confidence dots, the temperatures): the sheet may grow by just those
  const cols = await peekRows(page);
  check(cols.rows <= PEEK_ROWS + cols.more + PEEK_ROWS_SLACK, `peek: the day columns are ${cols.rows} px, want at most ${PEEK_ROWS + cols.more}`);
  check(peekH <= PEEK_MAX + cols.more + 0.5, `peek sheet height ${peekH} > ${PEEK_MAX + cols.more}`);
  // Peek holds its content: the summary sentence is on screen (at least one line) and every visible part of the focus card lies
  // inside the sheet, none cut by its bottom edge. (Measured, not a fixed floor: a live card with a one-line sentence is shorter.)
  const pc = await page.eval(`(() => { const sh = document.getElementById('home').getBoundingClientRect(); const s = document.querySelector('#focus-card .summary');
    const kids = [...document.querySelectorAll('#focus-card > *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; })
      .map((e) => { const r = e.getBoundingClientRect(); return { sel: e.className || e.tagName, t: r.top, b: r.bottom }; });
    const sr = s && s.getBoundingClientRect(); return { top: sh.top, bottom: sh.bottom, kids, summary: sr ? { t: sr.top, b: sr.bottom, h: sr.height, lh: parseFloat(getComputedStyle(s).lineHeight) } : null }; })()`);
  note(`peek content: sheet ${pc.top.toFixed(0)}..${pc.bottom.toFixed(0)}; ${pc.kids.map((k) => `${k.sel} ${k.t.toFixed(0)}..${k.b.toFixed(0)}`).join(', ')}`);
  check(pc.summary && pc.summary.h >= pc.summary.lh - 0.5, `peek sheet height ${peekH}: the summary sentence is not on screen at peek (${JSON.stringify(pc.summary)})`);
  for (const k of pc.kids) check(k.t >= pc.top - 0.5 && k.b <= pc.bottom + 0.5, `peek sheet height ${peekH} cuts the focus card's ${k.sel} (${k.t.toFixed(0)}..${k.b.toFixed(0)} in a sheet ${pc.top.toFixed(0)}..${pc.bottom.toFixed(0)})`);
  const content = await page.eval(`(() => { return document.getElementById('focus-card').scrollHeight; })()`);
  check(Math.abs(peekH - content) <= 2, `peek ${peekH} px is not its content's height (${content} px): peek must be content-driven`);
  await shareWithReset('peek', pk);

  // The week and Play are in the resting sheet and work there: seven whole day columns, each a 44 px target, and one Play button, all
  // inside the sheet, reachable by the keyboard (nothing around them is inert), each the topmost thing at its own middle.
  {
    const w = await page.eval(`(() => { const sh = document.getElementById('home').getBoundingClientRect(), c = document.getElementById('focus-card');
      const one = (e) => { const r = e.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { w: r.width, h: r.height, inside: r.left >= 0 && r.right <= innerWidth && r.top >= sh.top && r.bottom <= sh.bottom + 0.5, top: !!top && (top === e || e.contains(top)), inert: !!e.closest('[inert]'), name: (e.getAttribute('aria-label') || e.textContent).trim(), disabled: !!e.disabled }; };
      return { days: [...c.querySelectorAll('.strip-day')].map(one), play: [...document.querySelectorAll('#brief-pill')].map((e) => ({ ...one(e), inCard: c.contains(e) })) }; })()`);
    note(`peek week: ${w.days.length} days ${w.days.map((d) => d.w.toFixed(0) + 'x' + d.h.toFixed(0)).join(' ')}; Play ${JSON.stringify(w.play)}`);
    check(w.days.length >= 1 && w.days.every((d) => d.inside && d.top && !d.inert && d.name && d.w >= 43.99 && d.h >= 44), 'peek: a day column is outside the sheet, covered, inert, unnamed or under 44 px: ' + JSON.stringify(w.days));
    check(w.play.length === 1 && w.play[0].inCard && w.play[0].inside && w.play[0].top && !w.play[0].inert && !w.play[0].disabled && w.play[0].h >= 44, 'peek: Play is not one whole, pressable button in the resting sheet: ' + JSON.stringify(w.play));
    const t0 = await page.eval('__wse.store.get().t');
    if (w.days.length > 1) {
      await inp.tap(page, '#focus-card .strip-day[data-day="1"]'); await sleep(800);
      check((await page.eval('__wse.store.get().t')) !== t0 && (await snapNow()) === 'peek', 'peek: a tap on a day must move the map to it and leave the sheet at rest');
      await inp.key(page, null, 'ArrowLeft'); await inp.key(page, null, 'Enter'); await sleep(800);
      check(await page.eval(`document.activeElement?.closest?.('#focus-card') && document.activeElement.dataset.day === '0' && document.activeElement.classList.contains('is-active')`), 'peek: ArrowLeft then Enter must pick the first day and keep focus on it');
    }
    // the sheet still drags from a day and from Play, and the drag presses neither
    for (const from of ['#focus-card .strip-day[data-day="0"]', '#brief-pill']) {
      const before = await page.eval('__wse.store.get().t');
      await inp.drag(page, from, { by: { dx: 0, dy: -420 }, touch: true, steps: 12, ms: 320 }); await sleep(700);
      check((await snapNow()) !== 'peek', `peek: a drag up that starts on ${from} must raise the sheet`);
      check((await page.eval('__wse.store.get().t')) === before && !(await page.eval('__wse.ui.brief.isOpen()')), `peek: a drag from ${from} must not press it`);
      await reach('peek');
    }
  }

  // Peek holds the longest sentence whole: the focus card's sentence is replaced by a 110-character one, which takes a smaller type step;
  // every line is on screen, nothing is cut, its place is at most 60 px, the sheet is no taller and the chart keeps its share.
  {
    const orig = await page.eval(`document.querySelector('#focus-card .summary')?.textContent ?? null`);
    check(orig !== null, 'peek: the focus card has no summary sentence');
    if (orig !== null) {
      await page.eval(`document.querySelector('#focus-card .summary').textContent = ${JSON.stringify(LONG_SENTENCE)}`); await sleep(700);
      const r = await page.eval(`(() => { const s = document.querySelector('#focus-card .summary'), cs = getComputedStyle(s), lh = parseFloat(cs.lineHeight);
        const probe = s.cloneNode(true); probe.style.cssText = 'display:block;-webkit-line-clamp:none;overflow:visible;position:absolute;visibility:hidden;width:' + s.clientWidth + 'px'; s.parentNode.append(probe);
        const natural = Math.round(probe.getBoundingClientRect().height / lh); probe.remove();
        const b = s.getBoundingClientRect(), sh = document.getElementById('home').getBoundingClientRect();
        return { fs: parseFloat(cs.fontSize), lh, natural, shown: Math.round(b.height / lh), clipped: cs.overflowY !== 'visible' && s.scrollHeight > s.clientHeight + 1, week: document.querySelector('#focus-card .strip-frame').getBoundingClientRect().top, bottom: b.bottom, sheetBottom: sh.bottom, sheetH: sh.height }; })()`);
      const c3 = await chartShare(page, 'peek');
      note(`peek with the longest sentence (set at ${r.fs}/${r.lh} px): ${r.natural} lines wrapped, ${r.shown} shown, clipped ${r.clipped}, sheet ${r.sheetH.toFixed(0)} px, chart share ${(c3.share * 100).toFixed(1)}%`);
      check(r.fs >= 13 && r.shown * r.lh <= PEEK_SAY + 0.5, `peek: the 110-character sentence takes ${(r.shown * r.lh).toFixed(0)} px at ${r.fs} px type, want at most ${PEEK_SAY} px at 13 px or more`);
      check(r.shown === r.natural && !r.clipped, `peek cuts a ${r.natural}-line sentence to ${r.shown} line(s) (clipped ${r.clipped})`);
      check(r.bottom <= r.week + 0.5, `peek: the longest sentence runs into the week (${r.bottom.toFixed(0)} > ${r.week.toFixed(0)})`);
      check(r.bottom <= r.sheetBottom + 0.5, `peek: the longest sentence runs past the sheet (${r.bottom.toFixed(0)} > ${r.sheetBottom.toFixed(0)})`);
      const most = PEEK_MAX + cols.more, least = TARGET.peek - cols.more / 844;
      check(r.sheetH <= most + 0.5, `peek with the longest sentence is ${r.sheetH.toFixed(0)} px, over ${most.toFixed(0)}`);
      check(c3.share >= least, `chart share at peek with the longest sentence ${(c3.share * 100).toFixed(1)}% < ${(least * 100).toFixed(1)}%`);
      await page.eval(`document.querySelector('#focus-card .summary').textContent = ${JSON.stringify(orig)}`); await sleep(700);
    }
  }

  await reach('half'); await sleep(400);
  const hf = await chartShare(page, 'half');
  const half = hf.g.blocks.sheet;
  report('half', hf); note(`half sheet top ${half?.y.toFixed(1)} (${(HALF_TOP_DEFAULT.top * 100).toFixed(0)}% = ${(HALF_TOP_DEFAULT.top * 844).toFixed(1)})`);
  check(Math.abs(hf.tlH - TL_SPEC.half) <= 1, `half: measured timeline ${hf.tlH.toFixed(1)} px, spec ${TL_SPEC.half} px`);
  check(judge('half', hf).v !== 'fail', `chart share at half ${(hf.share * 100).toFixed(1)}% < 35% (measured boxes, no substitution)`);
  check(half && Math.abs(half.y - HALF_TOP_DEFAULT.top * 844) <= 1.5, `half sheet top ${half && half.y.toFixed(1)}, want ${(HALF_TOP_DEFAULT.top * 100).toFixed(0)}% = ${(HALF_TOP_DEFAULT.top * 844).toFixed(1)}`);
  // the trade-off, measured: the same half with the sheet top where spec 11.1 puts it (54%)
  if (HALF_TOP_DEFAULT.top !== HALF_TOP_DEFAULT.spec) {
    const was = await page.eval(`document.getElementById('app').style.getPropertyValue('--sheet-h')`);
    await page.eval(`document.getElementById('app').style.setProperty('--sheet-h', '${Math.round(844 * (1 - HALF_TOP_DEFAULT.spec))}px')`); await sleep(700);
    const at = await chartShare(page, 'half');
    await page.eval(`document.getElementById('app').style.setProperty('--sheet-h', ${JSON.stringify(was)})`); await sleep(700);
    note(`DEVIATION (spec 11.1, Josh-visible): half sheet top ${(HALF_TOP_DEFAULT.top * 100).toFixed(0)}% (spec ${(HALF_TOP_DEFAULT.spec * 100).toFixed(0)}%), sheet ${half ? half.h.toFixed(0) : '?'} px; at ${(HALF_TOP_DEFAULT.spec * 100).toFixed(0)}% the sheet would be ${Math.round(844 * (1 - HALF_TOP_DEFAULT.spec))} px and the chart ${(at.share * 100).toFixed(1)}% (${(at.without * 100).toFixed(1)}% with no legend at all), under 35%. ${HALF_TOP_DEFAULT.ref}`);
  }
  await shareWithReset('half', hf);
  // A wider UI font (Verdana here; DejaVu Sans on the Linux CI runner, whose fonts are wider than macOS's) must not cost the half snap its
  // share: the same pan-and-Reset measurement under a forced wide font keeps at least 4 px of legend height (about 0.35% of the chart) above the target.
  {
    await page.eval(`(() => { const st = document.createElement('style'); st.id = 'wide-font'; st.textContent = 'html, html * { font-family: Verdana, "DejaVu Sans", sans-serif !important; }'; document.head.append(st); })()`); await sleep(500);
    const wf = await chartShare(page, 'half');
    const wr = await shareWithReset('half', wf);
    const slack = 4 * (wr.legend ? wr.legend.w : 0) / (wr.g.canvas.w * wr.g.canvas.h);
    const parts = await page.eval(`JSON.stringify(['.mlg-toggle', '.mlg-title', '.mlg-mini', '.mlg-chev', '.mlg-what'].map((q) => { const e = document.querySelector('#map-legend ' + q); const r = e && e.getBoundingClientRect(); return r ? q.slice(5) + ' ' + r.width.toFixed(0) + 'x' + r.height.toFixed(0) + (e.scrollWidth > e.clientWidth + 0.5 ? ' (clipped)' : '') : q + ' n/a'; }))`);
    note(`wide font collapsed legend parts: ${parts}`);
    note(`wide font, half with Reset: chart share ${(wr.share * 100).toFixed(2)}% (target ${(TARGET.half * 100).toFixed(0)}% + ${(slack * 100).toFixed(2)}% for 4 px of legend height); legend ${wr.legend ? wr.legend.w.toFixed(0) + 'x' + wr.legend.h.toFixed(0) : 'n/a'}`);
    check(wr.share >= TARGET.half + slack, `wide font: half with Reset ${(wr.share * 100).toFixed(2)}% leaves less than 4 px of slack over ${(TARGET.half * 100).toFixed(0)}%`);
    await page.eval(`document.getElementById('wide-font')?.remove()`); await sleep(400);
  }

  // dragging: the handle, a body at the top, never a scrolled body (real touch)
  await reach('half');
  await page.eval(`document.getElementById('home-body').scrollTop = 0`);
  const snap = snapNow;
  await inp.drag(page, '#home-body', { by: { dx: 0, dy: 160 }, touch: true, steps: 10, ms: 260 }); await sleep(700);
  check((await snap()) === 'peek', `dragging down from a body scrolled to the top should collapse the sheet to peek, got ${await snap()}`);
  await reach('half');
  await page.eval(`(() => { const b = document.getElementById('home-body'); b.scrollTop = 120; })()`); await sleep(100);
  const st0 = await page.eval(`document.getElementById('home-body').scrollTop`);
  await inp.drag(page, '#home-body', { by: { dx: 0, dy: 160 }, touch: true, steps: 10, ms: 260 }); await sleep(700);
  check((await snap()) === 'half', `dragging a body that is scrolled down (scrollTop ${st0}) must not move the sheet, got ${await snap()}`);
  await inp.drag(page, '#sheet-handle', { by: { dx: 0, dy: 200 }, touch: true, steps: 10, ms: 260 }); await sleep(700);
  check((await snap()) === 'peek', `dragging the handle down from half should reach peek, got ${await snap()}`);

  // a horizontal swipe on the body at the top never moves the sheet, not even mid-gesture (spec 14.3, axis lock): a real touch
  // swipe of dx -160, dy +10, sampling the sheet's top edge after every move
  await reach('half');
  await page.eval(`document.getElementById('home-body').scrollTop = 0`);
  const sheetTop = () => page.eval(`document.getElementById('home').getBoundingClientRect().top`);
  const top0 = await sheetTop();
  const sp = await page.eval(`(() => { const b = document.getElementById('home-body').getBoundingClientRect(); return { x: b.left + b.width * 0.7, y: b.top + 60 }; })()`);
  const tp = (x, y) => [{ x, y, id: 0, radiusX: 1, radiusY: 1, force: 1 }];
  await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(sp.x, sp.y) });
  let maxMove = 0;
  for (let i = 1; i <= 10; i++) {
    await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(sp.x - 16 * i, sp.y + i) });
    await sleep(25);
    maxMove = Math.max(maxMove, Math.abs((await sheetTop()) - top0));
  }
  await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(600);
  note(`horizontal swipe (dx -160, dy +10) at half: sheet top ${top0.toFixed(1)}, largest move mid-gesture ${maxMove.toFixed(1)} px, after ${(await sheetTop()).toFixed(1)}, snap ${await snap()}`);
  check(maxMove <= 1, `a horizontal swipe moved the sheet by ${maxMove.toFixed(1)} px mid-gesture (axis lock: it must not move at all)`);
  check((await snap()) === 'half' && Math.abs((await sheetTop()) - top0) <= 1, `a horizontal swipe changed the sheet: snap ${await snap()}, top ${await sheetTop()} (was ${top0})`);
  await reach('peek');

  // the data chip in every state, at 390 px and at 320 px
  const states = {
    'live fresh': (m, now) => ({ ...m, sample: false, cases: undefined, run: iso(now - 9 * 3600e3) }),
    'live stale': (m, now) => ({ ...m, sample: false, cases: undefined, run: iso(now - 30 * 3600e3) }),
    'live very stale': (m, now) => ({ ...m, sample: false, cases: undefined, run: iso(now - 60 * 3600e3) }),
    'recorded': (m, now) => ({ ...m, sample: true, cases: undefined, sample_label: 'Recorded run shape, a deliberately long label that must truncate from the middle', run: iso(now - 40 * 3600e3) }),
    'multi-case': (m) => m,
  };
  await page.eval(`window.__iso = (ms) => { const d = new Date(ms); return d.toISOString().slice(0, 16) + 'Z'; }`);
  const baseM = await page.eval(`JSON.parse(JSON.stringify(__wse.data.getManifest()))`);
  const NOW = Date.UTC(2026, 10, 18, 22, 0);
  function iso(ms) { return new Date(ms).toISOString().slice(0, 16) + 'Z'; }
  for (const CW of [390, 320]) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: CW, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(400);
  for (const [name0, mk] of Object.entries(states)) {
    const name = `${name0} @${CW}`;
    const m = mk(baseM, NOW);
    // the multi-case state is also run without a start date: the chip and popover must not invent one
    if (name0 === 'multi-case' && CW === 390) { const nm = JSON.parse(JSON.stringify(m)); for (const k of Object.keys(nm.cases || {})) nm.cases[k].fields = []; await page.eval(`(() => { const hd = __wse.ui.header; hd.setManifest(${JSON.stringify(nm)}); })()`); await sleep(250); const t = await page.eval(`(() => { document.getElementById('data-chip').click(); const r = { chip: document.querySelector('#data-chip .chip-text').textContent, pop: document.getElementById('data-popover').innerText }; document.getElementById('data-chip').click(); return r; })()`); note(`no start date: chip "${t.chip}", popover "${t.pop.replace(/\n/g, ' | ')}"`); check(!/past data/i.test(t.chip + t.pop) && !/starts\s*\./i.test(t.pop) && !/It starts/.test(t.pop), `chip or popover invents a start date: "${t.chip}" / "${t.pop}"`); await sleep(100); }
    await page.eval(`(() => { const hd = __wse.ui.header; if (hd.setNow) hd.setNow(() => ${NOW}); hd.setManifest(${JSON.stringify(m)}); })()`); await sleep(250);
    const c = await page.eval(`(() => { const chip = document.getElementById('data-chip'); if (!chip) return null; const t = chip.querySelector('.chip-text') || chip; const cs = getComputedStyle(t);
      const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2; const r = t.getBoundingClientRect(); const cr = chip.getBoundingClientRect();
      return { text: t.textContent, full: chip.dataset.full || '', tail: chip.dataset.tail || '', ws: cs.whiteSpace, h: r.height, lh, sw: t.scrollWidth, cw: t.clientWidth, chipW: cr.width, chipH: cr.height, right: cr.right, vw: innerWidth }; })()`);
    if (!c) { check(false, `chip [${name}]: there is no #data-chip`); continue; }
    note(`chip [${name}]: "${c.text}" (full "${c.full}") ws=${c.ws} h=${c.h.toFixed(1)}/${c.lh} scroll ${c.sw}/${c.cw} chip ${c.chipW.toFixed(0)}x${c.chipH.toFixed(0)}`);
    check(c.ws === 'nowrap', `chip [${name}] white-space ${c.ws}, want nowrap`);
    check(c.h <= c.lh + 1, `chip [${name}] is ${c.h.toFixed(1)} px tall: more than one line (line box ${c.lh})`);
    check(c.sw <= c.cw + 1, `chip [${name}] text overflows: scrollWidth ${c.sw} > clientWidth ${c.cw}`);
    check(c.text.length > 3 && c.chipH <= 44.5, `chip [${name}] empty or taller than the header: "${c.text}" ${c.chipH}`);
    check(!/(\d|\b)\s?Z\b/.test(c.text) && !/(\d|\b)\s?Z\b/.test(c.full), `chip [${name}] shows a Z time suffix: "${c.text}" / "${c.full}"`);
    check(c.right <= c.vw + 0.5, `chip [${name}] leaves the screen`);
    // the tail stays whole and every visible piece is a whole word: nothing is cut mid-word, no ellipsis, no dropped age or warning
    check(!/…|\.\.\./.test(c.text), `chip [${name}] is cut with an ellipsis: "${c.text}"`);
    check(c.tail.length > 0 && c.text.endsWith(c.tail), `chip [${name}] lost its tail "${c.tail}": "${c.text}"`);
    const fw = new Set(c.full.split(/[\s·]+/).filter(Boolean));
    const frag = c.text.split(/[\s·]+/).filter(Boolean).filter((w) => !fw.has(w));
    check(frag.length === 0, `chip [${name}] shows fragments that are not whole words of "${c.full}": ${frag.join(', ')} in "${c.text}"`);
    if (name0 === 'live stale') check(/stale$/.test(c.text), `chip [${name}] must end with the stale warning: "${c.text}"`);
    if (name0 === 'live very stale') check(/very stale$/.test(c.text), `chip [${name}] must end with "very stale": "${c.text}"`);
  }
  // whatever hour the run started ("12 pm" is wider than "1 am"), the line keeps 4 px free, measured with a 4 px spacer after its last word
  const tight = [];
  for (let k = 0; k < 24; k++) {
    await page.eval(`__wse.ui.header.setManifest(${JSON.stringify(states['live fresh'](baseM, NOW - k * 3600e3))})`); await sleep(30);
    const o = await page.eval(`(() => { const t = document.querySelector('#data-chip .chip-text'), s = document.createElement('span'); s.style.cssText = 'display:inline-block;width:4px;height:1px'; t.append(s);
      const over = s.getBoundingClientRect().right - t.getBoundingClientRect().right; s.remove(); return { over, text: t.textContent }; })()`);
    if (o.over > 1) tight.push(`"${o.text}" ${o.over.toFixed(1)} px`);
  }
  check(tight.length === 0, `chip @${CW}: under 4 px free after ${tight.length} of 24 run hours: ${tight.join(', ')}`);
  // map tools and brand at this width: every #map-tools control sits inside the stage, and a brand stays visible in the header
  for (const withReset of [false, true]) {
    await page.eval(`document.getElementById('btn-reset').hidden = ${!withReset}`); await sleep(100);
    const g = await page.eval(`(() => { const st = document.getElementById('stage').getBoundingClientRect();
      const ctl = [...document.querySelectorAll('#map-tools button')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => { const r = b.getBoundingClientRect(); return { id: b.id || b.dataset.view, l: r.left, r: r.right, t: r.top, b: r.bottom, name: b.getAttribute('aria-label') || b.textContent.trim() }; });
      const vis = (el) => { if (!el) return false; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width >= 8 && r.height >= 8; };
      return { sl: st.left, sr: st.right, ctl, mark: vis(document.querySelector('#topbar .brand-mark')), name: vis(document.querySelector('#topbar .brand-name')) }; })()`);
    note(`map tools @${CW}${withReset ? ' with Reset shown' : ''}: ${g.ctl.map((c) => `${c.id} ${c.l.toFixed(0)}-${c.r.toFixed(0)}`).join(', ')} stage ${g.sl}-${g.sr}; brand mark ${g.mark} name ${g.name}`);
    check(g.ctl.length >= 4, `map tools @${CW}: only ${g.ctl.length} controls found`);
    for (const c of g.ctl) check(c.l >= g.sl - 0.5 && c.r <= g.sr + 0.5, `map tool ${c.id} @${CW} is outside the stage: ${c.l.toFixed(1)}-${c.r.toFixed(1)} on ${g.sl}-${g.sr}`);
    // under 420 px Reset has its own line right under the row (shell.css): it is checked to sit below, inside the stage
    const under = withReset && CW < 420 ? g.ctl.find((c) => c.id === 'btn-reset') : null;
    if (under) {
      const rowBottom = Math.max(...g.ctl.filter((c) => c !== under).map((c) => c.b));
      check(under.t >= rowBottom - 0.5 && under.t - rowBottom <= 8.5, `Reset @${CW} should sit just under the tools row: top ${under.t.toFixed(1)}, row bottom ${rowBottom.toFixed(1)}`);
      g.ctl = g.ctl.filter((c) => c !== under);
    }
    const span = Math.max(...g.ctl.map((c) => c.b)) - Math.min(...g.ctl.map((c) => c.t));
    for (const c of g.ctl) check(c.r - c.l >= 43.5 && c.b - c.t >= 43.5, `map tool ${c.id} @${CW}${withReset ? ' with Reset shown' : ''} is ${(c.r - c.l).toFixed(1)} x ${(c.b - c.t).toFixed(1)} px, under the 44 x 44 touch target`);
    check(span <= 44.5, `map tools @${CW}${withReset ? ' with Reset shown' : ''} wrap: the row spans ${span.toFixed(1)} px, want one 44 px row`);
    for (let i = 1; i < g.ctl.length; i++) check(g.ctl[i].l >= g.ctl[i - 1].r - 0.5, `map tools @${CW}: ${g.ctl[i - 1].id} and ${g.ctl[i].id} overlap`);
    const names = Object.fromEntries(g.ctl.map((c) => [c.id, c.name]));
    check(names.np === 'Regional' && names.nh === 'Hemisphere' && names.gl === 'Globe' && names.wm === 'World', `map tools @${CW}: the view buttons lost their full names: ${JSON.stringify(names)}`);
    check(g.mark || g.name, `header @${CW} shows no brand: mark visible ${g.mark}, name visible ${g.name}`);
  }
  await page.eval(`document.getElementById('btn-reset').hidden = true`);
  }
  // the map tools at every phone width that matters, Reset shown and hidden, with 4 px to spare on every fit (W4-10)
  await sweepTools(page, PHONE_WIDTHS, true, 844, check, note);
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(300);
  await page.eval(`(() => { const hd = __wse.ui.header; if (hd.setNow) hd.setNow(null); hd.setManifest(${JSON.stringify(baseM)}); })()`);

  // every control in the header and map tools has visible text (More menu opened by a real tap)
  await inp.tap(page, '#btn-more'); await sleep(500);
  const menuOpen = await page.eval(`(() => { const m = document.getElementById('display-menu'); return !!m && !m.hidden && m.getBoundingClientRect().width > 0; })()`);
  check(menuOpen, 'tapping More must open the menu (#display-menu)');
  const textless = await page.eval(`(() => { const scope = '#topbar, #map-tools, #display-menu'; const bad = [];
    for (const el of document.querySelectorAll('#topbar button, #map-tools button, #display-menu button, #display-menu [role=menuitemradio], #display-menu [role=menuitem]')) {
      const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1 || getComputedStyle(el).visibility === 'hidden') continue;
      if (${JSON.stringify(ICON_EXCEPTIONS)}.some((s) => el.matches(s))) continue;
      if (!el.innerText.trim()) bad.push((el.id || el.className || el.tagName) + ' aria-label=' + el.getAttribute('aria-label')); }
    return bad; })()`);
  check(textless.length === 0, 'controls without visible text: ' + textless.join('; '));
  const items = await page.eval(`[...document.querySelectorAll('#display-menu [data-group]')].map((g) => g.dataset.group + ':' + g.querySelector('.menu-label').textContent.trim())`);
  note('menu groups on the phone: ' + items.join(', '));
  check(['theme', 'chart', 'units', 'time'].every((g) => items.some((i) => i.startsWith(g + ':'))), 'the menu needs Theme, Chart, Units and Time groups: ' + items.join(', '));
  check(await page.eval(`!!document.querySelector('#display-menu [data-share]') && /Share/.test(document.querySelector('#display-menu [data-share]').textContent)`), 'the phone menu must carry a text Share item');
  const labels = await page.eval(`['theme','chart','units','time'].map((g) => document.querySelector('#display-menu [data-group="' + g + '"] .menu-label')?.textContent.trim())`);
  check(JSON.stringify(labels) === JSON.stringify(['Theme', 'Chart', 'Units', 'Time']), 'menu labels ' + JSON.stringify(labels));
  // every menu item is at least 44 px tall on the phone
  const small = await page.eval(`[...document.querySelectorAll('#display-menu button')].filter((b) => b.getBoundingClientRect().height > 0 && b.getBoundingClientRect().height < 44).map((b) => b.textContent.trim() + ' ' + b.getBoundingClientRect().height)`);
  check(small.length === 0, 'menu buttons under 44 px: ' + small.join('; '));
  await inp.key(page, null, 'Escape'); await sleep(300);
  check(await page.eval(`document.getElementById('display-menu').hidden`), 'Escape closes the menu');

  // no monospace outside #debug
  const mono = await page.eval(`[...document.querySelectorAll('#topbar *, #map-tools *, #home *, #display-menu *, #timeline *')].filter((e) => !e.closest('#debug') && e.getClientRects().length && /mono|menlo|consolas|courier/i.test(getComputedStyle(e).fontFamily) && e.textContent.trim()).map((e) => (e.id || e.className || e.tagName) + ': ' + getComputedStyle(e).fontFamily.slice(0, 40)).slice(0, 8)`);
  check(mono.length === 0, 'monospace outside #debug: ' + mono.join(' | '));

  // ================= Display menu: Auto follows the system, choices persist (desktop) =================
  // the desktop widths where the stage is narrow (900 to 1100 px) and the usual 1440: the same row, Reset shown and hidden
  await sweepTools(page, DESKTOP_WIDTHS, false, 800, check, note);
  await open(page, baseUrl, { w: 1440, h: 900, mobile: false, scheme: 'light' });
  const themeNow = () => page.eval(`document.documentElement.dataset.theme`);
  check((await themeNow()) === 'light', `Auto with a light system must be light, got ${await themeNow()}`);
  const hd2 = await page.eval(`(() => { const t = document.getElementById('topbar').getBoundingClientRect(); const b = (id) => { const e = document.getElementById(id); const r = e && e.getBoundingClientRect(); return r && r.width > 0 ? { text: e.textContent.trim(), h: r.height } : null; };
    return { h: t.height, display: b('btn-display'), share: b('btn-share'), more: b('btn-more'), chip: b('data-chip') }; })()`);
  note('desktop header: ' + JSON.stringify(hd2));
  check(Math.abs(hd2.h - 44) < 0.5, `desktop header height ${hd2.h}`);
  check(hd2.display && /^Display/.test(hd2.display.text) && hd2.share && hd2.share.text === 'Share' && !hd2.more, 'desktop header: Display and Share buttons with text, no More: ' + JSON.stringify(hd2));
  await inp.click(page, '#btn-display'); await sleep(400);
  check(await page.eval(`document.getElementById('btn-display').getAttribute('aria-expanded') === 'true'`), 'Display sets aria-expanded');
  const menuText = (await page.eval(`document.getElementById('display-menu').innerText`)).toLowerCase();
  for (const w of ['Theme', 'Chart', 'Units', 'Time', 'Auto', 'Light', 'Dark', 'Paper', 'Night', 'Metric']) check(menuText.includes(w.toLowerCase()), `Display menu lacks "${w}": ${menuText.replace(/\n/g, ' | ')}`);
  check(!(await page.eval(`!!document.querySelector('#display-menu [data-share]') && document.querySelector('#display-menu [data-share]').getClientRects().length > 0`)), 'the desktop menu does not repeat Share');
  await inp.click(page, '#display-menu [data-group="theme"] button[data-value="dark"]'); await sleep(300);
  check((await themeNow()) === 'dark', `Theme Dark must win over a light system, got ${await themeNow()}`);
  await inp.click(page, '#display-menu [data-group="chart"] button[data-value="night"]'); await sleep(200);
  await inp.click(page, '#display-menu [data-group="units"] button[data-value="us"]'); await sleep(200);
  const st = await page.eval(`(() => { const s = __wse.store.get(); return { themePref: s.themePref, ground: s.ground, units: s.units, theme: s.theme }; })()`);
  check(st.themePref === 'dark' && st.ground === 'night' && st.units === 'us', 'store keys themePref/ground/units not set: ' + JSON.stringify(st));
  check(await page.eval(`document.querySelector('#display-menu [data-group="theme"] button[data-value="dark"]').getAttribute('aria-checked') === 'true'`), 'the chosen theme item is aria-checked');
  // a reload keeps the choices
  await page.goto(baseUrl);
  await page.waitFor('window.__wse && window.__wse.ready === true', { timeout: 30000 }); await sleep(400);
  const st2 = await page.eval(`(() => { const s = __wse.store.get(); return { themePref: s.themePref, ground: s.ground, units: s.units, attr: document.documentElement.dataset.theme }; })()`);
  check(st2.themePref === 'dark' && st2.ground === 'night' && st2.units === 'us' && st2.attr === 'dark', 'Display choices did not survive a reload: ' + JSON.stringify(st2));
  // Auto again follows the system live
  await inp.click(page, '#btn-display'); await sleep(300);
  await inp.click(page, '#display-menu [data-group="theme"] button[data-value="auto"]'); await sleep(300);
  check((await themeNow()) === 'light', `Auto must follow the light system, got ${await themeNow()}`);
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await sleep(400);
  check((await themeNow()) === 'dark', `Auto must follow a system change to dark, got ${await themeNow()}`);
  await inp.key(page, null, 'Escape'); await sleep(200);

  // a theme saved by the MVP (legacy key 'theme') is honoured on boot: light beats a dark system until the Display menu is used
  await page.eval(`localStorage.setItem('wse.v1.prefs', JSON.stringify({ theme: 'light' }))`);
  await page.goto(baseUrl);
  await page.waitFor('window.__wse && window.__wse.ready === true', { timeout: 30000 }); await sleep(400);
  const lg = await page.eval(`({ attr: document.documentElement.dataset.theme, pref: __wse.store.get().themePref, sys: matchMedia('(prefers-color-scheme: light)').matches })`);
  note('legacy {theme:light} with a dark system: ' + JSON.stringify(lg));
  check(!lg.sys && lg.attr === 'light' && lg.pref === 'light', 'a saved legacy theme must survive: ' + JSON.stringify(lg));

  // stage: light hairline and shadow, dark rounded inset
  const stage = (th) => page.eval(`(() => { document.documentElement.dataset.theme = ${JSON.stringify(th)}; const e = document.getElementById('stage'); const cs = getComputedStyle(e); const r = e.getBoundingClientRect();
    return { border: cs.borderTopWidth + ' ' + cs.borderTopStyle, borderColor: cs.borderTopColor, shadow: cs.boxShadow, radius: cs.borderTopLeftRadius, left: r.left, top: r.top, right: innerWidth - r.right }; })()`);
  const sl = await stage('light'), sd = await stage('dark');
  note('stage light: ' + JSON.stringify(sl)); note('stage dark: ' + JSON.stringify(sd));
  check(sl.border === '1px solid' && sl.shadow !== 'none' && parseFloat(sl.radius) >= 14, 'light stage needs a 1 px hairline, a shadow and a 14 px radius: ' + JSON.stringify(sl));
  check(parseFloat(sd.radius) >= 14 && sd.left > 0 && sd.right > 0, 'dark stage needs the rounded inset: ' + JSON.stringify(sd));

  // ================= the resting sheet on a live run =================
  {
    const srv = await startServer({ dataDir: makeLiveLike(path.join(artifactTmp('s-shell-'), 'data'), path.join(path.dirname(DEFAULT_DATA), 'synthetic-15d')) });
    const b = await Browser.launch({ baseUrl: srv.baseUrl });
    try { await restChecks({ baseUrl: srv.baseUrl, b, check, note }); } finally { await b.close(); await srv.close(); }
  }

  for (const f of fails) console.log('  FAIL: ' + f);
  assert.ok(fails.length === 0, `${fails.length} S-SHELL failure(s):\n - ` + fails.join('\n - '));
  assert.deepEqual(page.errors(), [], JSON.stringify(page.errors()));
}
