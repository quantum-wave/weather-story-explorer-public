// Measures the app's own frame cost, long tasks and cached bytes in headless Chromium under a 4x CPU throttle (TEST-10).
// Headless throttling does not slow rasterisation and headless requestAnimationFrame sits at 16.7 ms (AUDIT-TESTS section 1), so the
// gate reads what the app measures itself: renderer.frameLog() (the per-frame script cost behind renderer.stats().frameMs, with its
// stages) and renderer.stats().bytes. A real phone's GPU is not measured here, and no real phone was.
import path from 'node:path';
import { Browser } from '../site/lib/cdp.mjs';
import { startServer } from '../site/lib/server.mjs';
import { BUDGETS } from './budgets.mjs';
import { endsCrisp, summariseFrames } from './gate.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const VIEW_IDS = ['np', 'nh', 'gl', 'wm'];
const VIEWPORTS = {
  phone: { width: 390, height: 844, dpr: 2, touch: true },
  desktop: { width: 1440, height: 900, dpr: 1, touch: false },
};

/** Page-side helpers: long-task recording, the CPU-bound loop (calibrated here, so unthrottled) and the known-positive injections. */
const SETUP = `(() => {
  window.__lt = [];
  // observe() of an unsupported type only warns
  if (!PerformanceObserver.supportedEntryTypes.includes('longtask')) window.__ltError = 'longtask is not a supported entry type';
  else try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ at: e.startTime, ms: e.duration }); }).observe({ type: 'longtask' }); } catch (e) { window.__ltError = String(e); }
  // iterations of a fixed loop that take 8 ms with no throttle: the median of 7 timed runs, scaled
  const spin = (n) => { let x = 0; for (let i = 0; i < n; i++) x += Math.sqrt(i); return x; };
  spin(2e5);
  const runs = [];
  for (let k = 0; k < 7; k++) { const t = performance.now(); spin(2e5); runs.push(performance.now() - t); }
  runs.sort((a, b) => a - b);
  window.__spin8 = Math.max(1000, Math.round(2e5 * 8 / runs[3]));
  window.__spin = spin;
  window.__calib = { iterations: window.__spin8, msPer200k: runs[3] };
  return window.__calib;
})()`;

const INJECT_CPU = `(() => { const r = window.__wse.renderer; let sink = 0; window.__injected = r.addOverlay(() => { sink += window.__spin(window.__spin8); }); return true; })()`;
// Allocates a screen-to-grid lookup (an Int32 and two Float32 arrays per pixel) for every view the renderer draws: what spec 4.2 removed.
const INJECT_LOOKUP = `(async () => {
  const { VIEWS } = await import('/js/contract.js'); const w = window.__wse, r = w.renderer;
  window.__injected = r.addOverlay(() => {
    const st = r.stats(), m = w.data.getManifest(), id = VIEWS[w.store.get().view], dom = m?.domains?.[id];
    if (dom) r.currentView().lookup(id, dom, Math.round(st.width * st.dpr), Math.round(st.height * st.dpr));
  });
  return true; })()`;
// Every composed frame's copy to the screen throws, as a compose that hands drawImage nothing does.
const INJECT_THROW = `(() => { const c = document.getElementById('map').getContext('2d'), draw = c.drawImage;
  c.drawImage = function (...a) { if (this.globalCompositeOperation === 'copy') throw new TypeError('injected frame error'); return draw.apply(this, a); };
  window.__uninject = () => { delete c.drawImage; }; return true; })()`;

/** A touch (phone) or mouse drag drawn along a small loop for `ms` of wall-clock time, so the gesture is as long as it says. */
async function gesture(page, { touch, ms, cx, cy, r = 70 }) {
  const send = (type, x, y) => touch
    ? page.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 0 }] })
    : page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: type === 'mouseMoved' ? 0 : 1 });
  const P = (t) => [cx + r * Math.sin(t * 2.2), cy + r * 0.6 * Math.sin(t * 3.1 + 1)];
  let [x, y] = P(0);
  await send(touch ? 'touchStart' : 'mousePressed', x, y);
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { [x, y] = P((Date.now() - t0) / 1000); await send(touch ? 'touchMove' : 'mouseMoved', x, y); await sleep(16); }
  await send(touch ? 'touchEnd' : 'mouseReleased', x, y);
}
/**
 * The sheet handle dragged 100 px (from the resting sheet, 297 px, to half, 354, and back) up or down in one second and let go. The map is not refitted while the handle moves (layout.js
 * refits it once the sheet has settled), so the cost of a sheet drag is the refit that follows: the caller reads the frame log after the
 * settle window.
 */
async function sheetGesture(page, { touch }, dir = 1) {
  const h = await page.eval(`(() => { const b = document.getElementById('sheet-handle')?.getBoundingClientRect(); return b && b.width ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null; })()`);
  if (!h) return false;
  const send = (type, x, y) => touch ? page.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 0 }] }) : page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  await send(touch ? 'touchStart' : 'mousePressed', h.x, h.y);
  const t0 = Date.now();
  let y = h.y;
  while (Date.now() - t0 < 1000) { y = h.y - dir * 100 * ((Date.now() - t0) / 1000); await send(touch ? 'touchMove' : 'mouseMoved', h.x, y); await sleep(16); }
  await send(touch ? 'touchEnd' : 'mouseReleased', h.x, y);
  return true;
}
/** Sheet up, down, up (peek to half to peek to half): three refits of the map, each a cold view, in one phase. */
async function sheetGestures(page, vp) {
  for (const dir of [1, -1, 1]) { if (!(await sheetGesture(page, vp, dir))) return false; await sleep(900); }
  return true;
}

async function openApp(browser, baseUrl, vp) {
  const page = await browser.newPage();
  await page.send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: vp.dpr, mobile: false });
  if (vp.touch) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.goto(baseUrl);
  await page.waitFor(`window.__wse && window.__wse.ready === true && !!window.__wse.renderer`, { timeout: 45000 });
  await page.eval(`window.__wse.store.set({ playing: false }); window.__wse.renderer.setFrameProbe(true)`);
  const calib = await page.eval(SETUP);
  return { page, calib };
}

/**
 * One phase of the frame budget: the frame log is emptied, the gesture runs, then the settle window passes (the 2 s the long-task budget
 * also covers), and only then is the frame log read, so the frames of the rest-quality compose that follows a gesture (REST_MS later) are
 * in it. Returns the frames, the long tasks that overlap the gesture or the window, and whether the finished map followed (waited for up to
 * crispWaitMs more; those later frames are not judged).
 */
export async function runPhase(page, fn, { settleMs = BUDGETS.settleMs, crispWaitMs = BUDGETS.crispWaitMs, wait = sleep } = {}) {
  await page.eval(`window.__wse.renderer.frameLog(true)`);
  const t0 = await page.eval('performance.now()');
  await fn();
  const t1 = await page.eval('performance.now()');
  await wait(settleMs);
  const logged = await page.eval(`window.__wse.renderer.frameLog()`);
  const longTasks = await page.eval(`window.__lt.filter((e) => e.at + e.ms >= ${t0} && e.at <= ${t1 + settleMs}).map((e) => ({ at: Math.round(e.at - ${t0}), ms: Math.round(e.ms) }))`);
  let crisp = endsCrisp(logged), waited = 0;
  for (; !crisp && waited < crispWaitMs; waited += 200) { await wait(200); crisp = endsCrisp(await page.eval(`window.__wse.renderer.frameLog()`)); }
  return { logged, longTasks, crisp, crispLateMs: waited };
}

const useView = async (page, view) => {
  await page.eval(`(async () => { const w = window.__wse; w.renderer.resetView(0); w.store.set({ view: ${JSON.stringify(view)}, playing: false }); await w.renderer.ensureFor({ view: ${JSON.stringify(view)} }); })()`);
  await sleep(900);
};
const zoomIn = (page) => page.eval(`(() => { const r = window.__wse.renderer; r.resetView(0); r.centreOn(40, -100, 0, 2.5); return true; })()`);
const heap = async (page) => (await page.send('Runtime.getHeapUsage')).usedSize;

/**
 * Run the measurement. opts: { viewports: ['phone', 'desktop'], views, inject: null | 'cpu' | 'lookup' | 'throw', frames: true, bytes: true, playMs, dragMs, log }.
 * The 'cpu' injection is active during the frame phases, the 'throw' injection inside each phase, and the 'lookup' injection during the pans.
 */
export async function measure(opts = {}) {
  const { viewports = ['phone', 'desktop'], views = VIEW_IDS, inject = null, frames = true, bytes = true, playMs = 3000, dragMs = 2000, gestures = null, log = () => {} } = opts;
  const server = await startServer({});
  let browser;
  const report = { budgets: BUDGETS, inject, note: 'No real phone was measured: headless Chromium on this Mac with a 4x CPU throttle; a real phone GPU is not measured.' };
  try {
    browser = await Browser.launch({ baseUrl: server.baseUrl, width: 1440, height: 900 });
    report.chrome = (await browser.conn.send('Browser.getVersion')).product;
    for (const name of viewports) {
      const vp = VIEWPORTS[name], res = (report[name] = { viewport: vp, phases: [], bytesByView: {} });
      const { page, calib } = await openApp(browser, server.baseUrl, vp);
      const texts = () => page.errors().map((e) => String(e.text).split('\n')[0]);
      res.errors = []; let seen = 0; // seen: how many of the page's errors are already in the report
      try {
        res.calibration = calib;
        // ---- frame budget: 4x CPU throttle, every view played, dragged (rotated on the globe and hemisphere), zoomed and dragged; the sheet once ----
        if (frames && name === 'phone') {
          await page.send('Emulation.setCPUThrottlingRate', { rate: BUDGETS.throttle });
          if (inject === 'cpu') await page.eval(INJECT_CPU);
          const phase = async (view, gestureName, fn) => {
            if (gestures && !gestures.includes(gestureName)) return;
            res.errors.push(...texts().slice(seen)); seen = texts().length;
            if (inject === 'throw') await page.eval(INJECT_THROW);
            const { logged, longTasks, crisp, crispLateMs } = await runPhase(page, fn);
            if (inject === 'throw') await page.eval('window.__uninject()');
            const errors = texts().slice(seen); seen += errors.length;
            const ph = { view, gesture: gestureName, frames: summariseFrames(logged), endsCrisp: crisp, crispLateMs, errors, longTasks };
            res.phases.push(ph);
            log(`  ${name} ${view} ${gestureName}: ${ph.frames.frames} frames, p95 ${ph.frames.p95} ms (${ph.frames.worstStage} ${ph.frames.tail[ph.frames.worstStage]}), long tasks ${longTasks.length}, errors ${errors.length}, finished map ${crispLateMs} ms after the window${ph.endsCrisp ? '' : ', never crisp'}`);
          };
          for (const view of views) {
            await useView(page, view);
            await phase(view, 'play', async () => { await page.eval(`window.__wse.store.set({ playing: true })`); await sleep(playMs); await page.eval(`window.__wse.store.set({ playing: false })`); });
            await phase(view, view === 'gl' || view === 'nh' ? 'rotate' : 'drag', () => gesture(page, { touch: vp.touch, ms: dragMs, cx: vp.width / 2, cy: 260 }));
            await zoomIn(page); await sleep(900);
            await phase(view, 'zoomed drag', () => gesture(page, { touch: vp.touch, ms: dragMs, cx: vp.width / 2, cy: 260 }));
          }
          await useView(page, 'np');
          if (!gestures || gestures.includes('sheet drag')) await phase('np', 'sheet drag', () => sheetGestures(page, vp));
          await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
          if (inject === 'cpu') await page.eval(`window.__injected()`);
          res.longTaskApi = (await page.eval('window.__ltError || "ok"'));
        }
        // ---- memory budget: 20 pans in every view (unthrottled: bytes and heap do not depend on CPU speed) ----
        if (bytes) {
          if (inject === 'lookup') await page.eval(INJECT_LOOKUP);
          let peak = 0, peakView = '', heapPeak = 0;
          for (const view of views) {
            await useView(page, view); await zoomIn(page); await sleep(700);
            let vPeak = 0;
            for (let i = 0; i < BUDGETS.pans; i++) {
              const a = (i / BUDGETS.pans) * 2 * Math.PI, cx = vp.width / 2, cy = name === 'phone' ? 260 : 450;
              await gesture(page, { touch: vp.touch, ms: 220, cx: cx + 40 * Math.cos(a), cy: cy + 40 * Math.sin(a), r: 50 });
              await sleep(160);
              const b = await page.eval(`window.__wse.renderer.stats().bytes`);
              vPeak = Math.max(vPeak, b); heapPeak = Math.max(heapPeak, await heap(page));
            }
            await sleep(1200); // the rest raster follows the last pan
            vPeak = Math.max(vPeak, await page.eval(`window.__wse.renderer.stats().bytes`)); heapPeak = Math.max(heapPeak, await heap(page));
            res.bytesByView[view] = vPeak;
            if (vPeak > peak) { peak = vPeak; peakView = view; }
            log(`  ${name} ${view}: ${BUDGETS.pans} pans, renderer bytes peak ${(vPeak / 1048576).toFixed(1)} MB`);
          }
          res.bytesPeak = peak; res.bytesPeakView = peakView; res.heapPeak = heapPeak;
          log(`  ${name}: bytes peak ${(peak / 1048576).toFixed(1)} MB (${peakView}), JS heap peak ${(heapPeak / 1048576).toFixed(1)} MB`);
        }
        res.errors.push(...texts().slice(seen));
      } finally { await page.close(); }
    }
    return report;
  } finally {
    try { await browser?.close(); } catch {}
    try { await server.close(); } catch {}
  }
}
