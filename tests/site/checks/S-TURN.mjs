// S-TURN: what a turned map shows, frame by frame, read from the canvas the renderer drew (390 x 844 at 2x, and 1100 x 620).
//   - linework: at rest, during a drag, in a still and at a large turn with zoom and pan, the coast and borders of World and Regional pass
//     through the projected points of the geometry they are drawn from, and the land fill lies on the land;
//   - after a turn (a drag, Center here, a transform set at once), stopped and while playing on a slow device, no frame shows the map
//     at its old rotation, no frame is blank and none throws;
//   - a tap, or a share image, while the crisp raster is being built still ends on the crisp picture;
//   - the old frame shown while the padding changes and the view then moves sits where the projection says;
//   - while a refitted view's layers are drawn the old frame is not painted again and again, and an overlay that changes meanwhile shows at once.
import { mount, sleep } from '../wp2/shot.mjs';

export const id = 'S-TURN';
export const freshProfile = true;
export const timeoutMs = 240000;

// The contours, hatch and marks are off, so the only near-black pixels on Paper are the coast and the borders.
const SETUP = `(() => {
  const w = window.__wp2, r = w.renderer, T = window.__turn = {}; r.resize();
  const raf = () => new Promise((f) => requestAnimationFrame(f)), after = () => new Promise((f) => { const c = new MessageChannel(); c.port1.onmessage = () => f(); requestAnimationFrame(() => c.port2.postMessage(0)); });
  T.after = after;
  T.points = (kind) => { const g = w.basemap.basemapData()[kind], out = []; for (const l of (g.coordinates || g.geometry.coordinates)) for (let i = 0; i < l.length; i++) out.push(l[i]); const st = Math.max(1, Math.floor(out.length / 40000)); return out.filter((_, i) => i % st === 0); };
  // share of the projected points with a near-black pixel within 1.5 CSS px, over the canvas and in the worst of its 3 x 3 cells; the same for points moved 9 px (chance)
  T.hits = (kind, { cv = w.canvas, project = r.project, cw = r.stats().width, ch = r.stats().height, dark = 110, only = null } = {}) => {
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, sc = cv.width / cw, rad = Math.ceil(1.5 * sc);
    const at = (x, y) => { const X = Math.round(x * sc), Y = Math.round(y * sc); for (let j = Y - rad; j <= Y + rad; j++) for (let i = X - rad; i <= X + rad; i++) { if (i < 0 || j < 0 || i >= cv.width || j >= cv.height) continue; const o = 4 * (j * cv.width + i); if (d[o + 3] > 128 && Math.max(d[o], d[o + 1], d[o + 2]) < dark) return 1; } return 0; };
    let n = 0, hit = 0, chance = 0; const cells = Array.from({ length: 9 }, () => [0, 0]);
    for (const [i, ll] of T.points(kind).entries()) {
      const p = project(ll); if (!p || p[0] < 4 || p[1] < 4 || p[0] > cw - 4 || p[1] > ch - 4 || (only && !only.has(i))) continue;
      const h = at(p[0], p[1]), c = cells[Math.floor((3 * p[1]) / ch) * 3 + Math.floor((3 * p[0]) / cw)]; n++; hit += h; chance += at(p[0] + 6, p[1] + 7); c[0]++; c[1] += h;
    }
    const pc = (a, b) => +((100 * a) / Math.max(1, b)).toFixed(1);
    return { n, hit: pc(hit, n), chance: pc(chance, n), worst: Math.min(...cells.filter((c) => c[0] >= 25).map((c) => pc(c[1], c[0]))) };
  };
  const g = document.createElement('canvas'), W = 130, H = Math.round((130 * r.stats().height) / r.stats().width); g.width = W; g.height = H; const c = g.getContext('2d', { willReadFrequently: true });
  T.snap = () => { c.clearRect(0, 0, W, H); c.drawImage(w.canvas, 0, 0, W, H); return c.getImageData(0, 0, W, H).data; };
  T.diff = (a, b, over = 60) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > over) n++; return +((400 * n) / a.length).toFixed(2); };
  T.blank = (a) => { let n = 0; for (let i = 3; i < a.length; i += 4) if (a[i] < 128) n++; return +((400 * n) / a.length).toFixed(1); };
  T.record = async (ms) => { const t0 = performance.now(); T.frames = []; while (performance.now() - t0 < ms) { await after(); T.frames.push({ d: T.snap(), q: r.stats().quality }); } return T.frames.length; };
  T.judge = (init) => { const last = T.snap(), rows = T.frames.map((f) => ({ q: f.q, old: T.diff(f.d, init), end: T.diff(f.d, last), blank: T.blank(f.d) })), stale = rows.filter((x) => x.old < x.end), blank = rows.filter((x) => x.blank > 1);
    return { frames: rows.length, turned: T.diff(init, last), stale: stale.length, blank: blank.length, worst: stale[0] || blank[0] || null }; };
  T.sharp = () => { const a = T.snap(), q = r.stats().rasterQuality; r.draw(); return { quality: q, diff: T.diff(a, T.snap(), 12) }; };
  return true; })()`;

export async function run({ page, baseUrl, assert }) {
  await page.goto(baseUrl);
  await page.waitFor('window.__wse && window.__wse.ready === true', { timeout: 45000 });
  const W2 = (expr) => page.eval(`window.__wp2.${expr}`), T = (expr) => page.eval(`window.__turn.${expr}`);
  const setView = async (view, extra = {}) => {
    await page.eval(`(async () => { const w = window.__wp2; w.store.set(${JSON.stringify({ lens: 'z', ground: 'paper', theme: 'light', t: 12, playing: false, overlays: { contours: false, marks: false, doubt: false }, ...extra, view })}); await w.renderer.ensureFor({}); w.renderer.resetView(0); })()`);
    await sleep(900); await W2('renderer.draw()');
  };
  const open = async (w, h, dpr) => { await mount(page, { width: w, height: h, dpr }); await page.waitFor('window.__wp2.basemap.basemapTier() === 2', { timeout: 30000 }); await page.eval(SETUP); };
  const mouse = (type, x, y) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: type === 'mouseMoved' ? 0 : 1 });
  const press = async (a, b, steps = 14) => { await mouse('mousePressed', a[0], a[1]); for (let i = 1; i <= steps; i++) { await mouse('mouseMoved', a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps); await sleep(16); } await sleep(150); };
  /** Wait until the rest frame of the present view is on the screen and nothing more is being built. */
  const settled = async () => { await sleep(400); for (let i = 0, same = 0, n = -1; i < 60 && same < 4; i++) { const st = await W2('renderer.stats()'), m = st.quality === 'rest' && st.rasterQuality === 'rest' ? st.composes : -1; same = m === n && m >= 0 ? same + 1 : 0; n = m; await sleep(120); } };
  const seen = [], bad = [], expect = (ok, msg) => { if (!ok) bad.push(msg); }; // every part runs: one run names all that is wrong
  const good = (what, h, min = 90, worst = 80, atLeast = 60) => { seen.push(`${what} ${h.hit}% (chance ${h.chance}%)`); expect(h.n >= atLeast && h.hit >= min && h.worst >= worst, `${what}: ${h.hit}% of ${h.n} projected points lie on a drawn line, ${h.worst}% in the worst part of the frame (at least ${min} and ${worst}; ${h.chance}% by chance)`); };

  // ---- 1. The linework and land of a turned World and Regional ----
  for (const [view, w, h, dpr, turns, coast, border] of [
    ['wm', 1100, 620, 1, [{ k: 1, tx: 0, ty: 0, rot: [90, 0, 0] }, { k: 1, tx: 0, ty: 0, rot: [-60, 0, 0] }], 'coastMid', 'bordersMid'],
    ['np', 390, 844, 2, [{ k: 1, tx: 0, ty: 0, rot: [12, 0, 0] }, { k: 3, at: [160, 56], rot: [60, 0, 0] }, { k: 3, at: [-64, 46], rot: [-60, 0, 0] }, { k: 3, at: [153, 59], rot: [-60, 0, 0] }], 'coast', 'borders'],
  ]) {
    await open(w, h, dpr); await setView(view);
    good(`${view} unturned coast`, await T(`hits('${coast}')`));
    for (const x of turns) {
      if (x.at) { // as far as the data lets it turn with that place toward the middle
        await page.eval(`(async () => { const r = window.__wp2.renderer; let tx = 0, ty = 0; for (let i = 0; i < 6; i++) { await r.setTransform({ k: ${x.k}, tx, ty, rot: ${JSON.stringify(x.rot)} }, 0); const p = r.project(${JSON.stringify(x.at)}), g = r.getTransform(); tx = g.tx + ${w / 2} - p[0]; ty = g.ty + ${h / 2} - p[1]; } })()`);
      } else await W2(`renderer.setTransform(${JSON.stringify(x)}, 0)`);
      await settled();
      const got = await W2('renderer.getTransform()'), name = `${view} turned ${got.rot[0].toFixed(0)} at ${got.k}x${x.at ? ` near ${x.at}` : ''}`;
      assert.ok(Math.abs(got.rot[0]) > 5, `${name}: the view turned (${JSON.stringify(got)})`);
      good(`${name} coast at rest`, await T(`hits('${coast}')`));
      if (got.k === 1) good(`${name} borders at rest`, await T(`hits('${border}')`));
      await W2('renderer.draw()'); good(`${name} coast, exact draw`, await T(`hits('${coast}')`));
    }
    // the land fill, without the field over it
    const land = await page.eval(`(async () => { const w = window.__wp2, r = w.renderer, { theme } = await import('/js/render/theme.js'); await r.setTransform({ k: 1, tx: 0, ty: 0, rot: [12, 0, 0] }, 0); r.draw();
      const mv = r.currentView(), cv = document.createElement('canvas'); cv.width = ${w}; cv.height = ${h}; const c = cv.getContext('2d'); w.basemap.drawFills(c, mv, theme('light'), false, 'paper');
      const hex = (ll) => { const p = mv.project(ll); return p && p[0] > 2 && p[1] > 2 && p[0] < ${w - 2} && p[1] < ${h - 2} ? [...c.getImageData(Math.round(p[0]), Math.round(p[1]), 1, 1).data].slice(0, 3).join() : null; };
      return { land: [[-118, 48], [-112, 40], [-121, 53], [-105, 35], [-5, 23], [25, 5], [100, 65]].map(hex).filter(Boolean), sea: [[-135, 45], [-140, 35], [-130, 33], [-35, 33], [80, -20]].map(hex).filter(Boolean) }; })()`);
    expect(land.land.length >= 2 && land.land.every((x) => x === '233,230,224') && land.sea.length >= 2 && land.sea.every((x) => x === '246,247,249'), `${view} turned 12: the land fill lies on the land and not on the sea: ${JSON.stringify(land)}`);
    // two stills of one size at two turns
    for (const lam of [0, 14]) {
      const h2 = await page.eval(`(() => { const r = window.__wp2.renderer, cv = document.createElement('canvas'); cv.width = cv.height = 600; const p = r.renderTo(cv.getContext('2d'), { width: 600, height: 600, xf: { k: 1, tx: 0, ty: 0, rot: [${lam}, 0, 0] } }); return window.__turn.hits('coastMid', { cv, project: p.project, cw: 600, ch: 600 }); })()`);
      good(`${view} still turned ${lam} coast`, h2, 90, 0); // an atoll is a grey dot at 1x: only the whole is judged
    }
    // the button still down: the coarse coast of a turning frame follows the turn
    await W2('renderer.resetView(0)'); await settled();
    await press([w / 2 - 75, 300], [w / 2 + 75, 300]);
    assert.equal((await W2('renderer.stats()')).quality, 'rotate', `${view}: a held drag shows a rotate frame`);
    const live = await T(`hits('coastRot', { dark: 150 })`), rot = (await W2('renderer.getTransform()')).rot[0];
    await mouse('mouseReleased', w / 2 + 75, 300);
    good(`${view} coast while turning (${rot.toFixed(0)})`, live, 90, 0, 25);
  }

  // ---- 2. No frame at the old rotation, blank or thrown after a turn: stopped, then playing on a device that splits its steps ----
  await open(390, 844, 2);
  const frames = [];
  let thrown = 0;
  const clean = (what, j) => {
    const errs = page.errors().slice(thrown); thrown += errs.length; frames.push(`${what} ${j.frames} (turned ${j.turned}%)`);
    expect(j.frames >= 8 && j.turned > 2, `${what}: ${j.frames} frames read, the turn changed ${j.turned}% of the picture`);
    expect(!j.stale && !j.blank, `${what}: ${j.stale} of ${j.frames} frames show the old rotation and ${j.blank} are blank: ${JSON.stringify(j.worst)}`);
    expect(!errs.length, `${what}: ${errs.length} frames threw: ${errs[0]?.text.slice(0, 90)}`);
  };
  for (const playing of [false, true]) {
    for (const view of ['gl', 'nh', 'wm']) {
      await page.eval('window.__slow?.()'); await page.eval('window.__slow = null');
      await setView(view); await page.eval('window.__init = window.__turn.snap()');
      if (playing) { // an overlay that costs 20 ms a frame makes every playing step a split one
        await page.eval(`(() => { const w = window.__wp2; window.__slow = w.renderer.addOverlay(() => { const t = performance.now(); while (performance.now() - t < 20); }); w.store.set({ playing: true }); let t = 12; window.__clock = setInterval(() => w.store.set({ t: (t += 0.25) }), 40); })()`);
        await sleep(1200);
      }
      await press([150, 300], [240, 300]); // 90 px: the test field repeats every 120 degrees, 130 px of World
      const rec = T('record(1500)'); await mouse('mouseReleased', 240, 300); await rec;
      if (playing) await page.eval('clearInterval(window.__clock); window.__wp2.store.set({ playing: false })');
      await settled();
      clean(`${view} ${playing ? 'playing' : 'stopped'} drag`, await T('judge(window.__init)'));
    }
  }
  await page.eval('window.__slow?.(); window.__slow = null');
  for (const [view, what, go] of [['gl', 'Center here', 'centreHere(-60, 10, 300)'], ['wm', 'a transform set at once', 'setTransform({ k: 1, tx: 0, ty: 0, rot: [80, 0, 0] }, 0)'], ['nh', 'a transform set at once', 'setTransform({ k: 1, tx: 0, ty: 0, rot: [70, 20, 0] }, 0)']]) {
    await setView(view);
    await page.eval(`(async () => { window.__init = window.__turn.snap(); await window.__wp2.renderer.${go}; await window.__turn.record(900); })()`);
    await settled(); clean(`${view} ${what}`, await T('judge(window.__init)'));
  }

  // one raster drawn at 1x (a turn on a reduced canvas) and then at 2x (the coarse field under the rest raster), as a slow device sizes them
  const twice = await page.eval(`(async () => { const { makeScene } = await import('/js/render/compose.js'), w = window.__wp2, scene = makeScene(), mv = scene.viewFor('gl', 390, 844), out = {};
    const draw = (t, dpr) => { const cv = document.createElement('canvas'); cv.width = 390 * dpr; cv.height = 844 * dpr; const c = cv.getContext('2d'); c.scale(dpr, dpr); scene.compose(c, mv, { s: { ...w.store.get(), t }, dpr, rasterDpr: 1, quality: 'rotate' }); return Array.from({ length: 144 }, (_, i) => [...c.getImageData((100 + 17 * (i % 12)) * dpr, (330 + 17 * Math.floor(i / 12)) * dpr, 1, 1).data]); };
    const differ = (a, b) => a.filter((p, i) => Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]) > 40).length;
    for (const t of [0, 24]) await w.renderer.ensureFor({ view: 'gl', t });
    try { const a = [draw(0, 1), draw(0, 2)], b = [draw(24, 1), draw(24, 2)]; Object.assign(out, { first: differ(...a), second: differ(...b), times: differ(a[0], b[0]) }); } catch (e) { out.threw = e.message.slice(0, 80); }
    return out; })()`);
  expect(!twice.threw && twice.times >= 20 && twice.first <= 8 && twice.second <= 8, `a raster drawn at 1x and then at 2x shows the same field (points of 144 that differ, and between the two times): ${JSON.stringify(twice)}`);
  frames.push(`1x then 2x ${JSON.stringify(twice)}`);

  // ---- 3. A tap, or a share image, while the rest raster is being sliced: the picture still ends crisp ----
  await page.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const crisp = [];
  for (const [view, act] of [['gl', 'tap'], ['np', 'tap'], ['np', 'still'], ['np', 'wheel']]) {
    await setView(view); await sleep(4200); // a press warms the turn up once in 4 s
    const r = await page.eval(`(async () => { const w = window.__wp2, r = w.renderer, T = window.__turn, slices = () => r.frameLog().filter((f) => f.slice).length;
      const step = async (t, act) => { r.frameLog(true); w.store.set({ t }); let n = 0; for (let i = 0; i < 300 && !n; i++) { await T.after(); n = slices(); } if (act) act(); const at = slices(); await new Promise((f) => setTimeout(f, 2500)); return { at, all: slices() }; };
      const o = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 200, clientY: 300, button: 0 };
      // 'wheel': zooming out at the least zoom, a gesture that ends on the transform it began with
      const acts = { wheel: () => w.canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 200, clientX: 200, clientY: 300, cancelable: true })), tap: () => { w.canvas.dispatchEvent(new PointerEvent('pointerdown', o)); w.canvas.dispatchEvent(new PointerEvent('pointerup', o)); }, still: () => { const cv = document.createElement('canvas'); cv.width = cv.height = 200; r.renderTo(cv.getContext('2d'), { width: 200, height: 200 }); } };
      const plain = await step(15, null); await new Promise((f) => setTimeout(f, 2000)); const hit = await step(18, acts['${act}']); return { plain, hit, ...T.sharp() }; })()`);
    assert.ok(r.plain.all >= 2 && r.hit.at < r.plain.all, `${view} ${act}: it lands while the raster is being built (after ${r.hit.at} of ${r.plain.all} slices)`);
    crisp.push(`${view} ${act} ${r.diff}%`);
    expect(r.quality === 'rest' && r.diff < 0.05, `${view}: after a ${act} during the rest raster the settled map differs from an exact draw on ${r.diff}% of the picture (raster '${r.quality}')`);
  }
  await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });

  // ---- 4. The padding changes, then the view moves: the old frame is moved to where the projection says ----
  await setView('np');
  const pads = await page.eval(`(async () => { const w = window.__wp2, r = w.renderer, T = window.__turn, pts = T.points('coast'), only = new Set(), st = r.stats(), out = [];
    pts.forEach((ll, i) => { const p = r.project(ll); if (p && p[0] > 8 && p[1] > 8 && p[0] < st.width - 8 && p[1] < st.height - 8) only.add(i); }); // what the old frame holds
    r.setPadding({ top: 56, bottom: 420 }); const done = r.centreOn(40, -120, 700, 2); let end = false; done.then(() => { end = true; });
    while (!end) { await T.after(); if (end) break; const k = r.getTransform().k; if (k > 1.05 && k < 1.97 && (!out.length || k - out.at(-1).k > 0.15)) out.push({ k: +k.toFixed(2), ...T.hits('coast', { only, dark: 170 }) }); }
    r.setPadding({}); return out; })()`);
  assert.ok(pads.length >= 2, `frames were read while the view moved: ${pads.length}`);
  for (const h of pads) good(`padding then centre at ${h.k}x`, h, 85, 0);

  // ---- 5. A refit on a slow device: the old frame is moved once, and painted again only when something else changes ----
  await page.eval(`(() => { const w = window.__wp2, r = w.renderer; window.__calls = 0;
    window.__off = r.addOverlay((c, p, s) => { window.__calls++; c.fillStyle = s.focus ? '#ff00ff' : '#00ff00'; c.fillRect(100, 300, 10, 10); }); })()`);
  await page.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const refits = {};
  for (const act of ['none', 'focus']) {
    await page.eval(`(() => { const w = window.__wp2; w.store.set({ focus: null }); w.renderer.setPadding({}); w.renderer.resetView(0); })()`);
    await sleep(2500); await page.eval('window.__wp2.renderer.draw()'); await sleep(1200);
    const o = refits[act] = await page.eval(`(async () => { const w = window.__wp2, r = w.renderer, ctx = w.canvas.getContext('2d'), sc = w.canvas.width / r.stats().width;
      const pink = () => ctx.getImageData(Math.round(105 * sc), Math.round(305 * sc), 1, 1).data.slice(0, 3).join() === '255,0,255';
      window.__calls = 0; r.frameLog(true); const c0 = r.stats().composes; r.setPadding({ top: 56, bottom: 300 });
      let acted = false, saw = false;
      for (const t0 = performance.now(); performance.now() - t0 < 6000 && r.stats().composes === c0;) { await window.__turn.after();
        if (r.stats().composes !== c0) break;
        if (acted && !saw) saw = pink();
        if (!acted && r.frameLog().length >= 3) { acted = true; if ('${act}' === 'focus') w.store.set({ focus: { lat: 40, lon: -100, label: 'x' } }); } }
      return { acted, saw, calls: window.__calls, waited: r.frameLog().filter((f) => !f.composed && !f.slice).length }; })()`);
    assert.ok(o.acted && o.waited >= 5, `refit, ${act}: the layers took several frames: ${JSON.stringify(o)}`);
  }
  await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.eval(`(() => { window.__off(); window.__wp2.store.set({ focus: null }); window.__wp2.renderer.setPadding({}); })()`);
  expect(refits.none.calls <= 4, `refit: the unchanged old frame was painted ${refits.none.calls} times while the layers were drawn (${refits.none.waited} frames)`);
  expect(refits.focus.saw, `refit: an overlay change showed only once the layers were done: ${JSON.stringify(refits.focus)}`);

  expect(!page.errors().length, 'console errors: ' + JSON.stringify(page.errors().map((e) => e.text.slice(0, 120))));
  assert.ok(!bad.length, `${bad.length} wrong: ${bad.join(' | ')}`);
  console.log(`  S-TURN linework: ${seen.join('; ')}\n  S-TURN frames read, none old, blank or thrown: ${frames.join('; ')}\n  S-TURN crisp: ${crisp.join('; ')}\n  S-TURN refit: ${JSON.stringify(refits)}`);
}
