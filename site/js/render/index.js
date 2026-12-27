// Map renderer: one canvas, four projections (Regional conic, Hemisphere stereographic, Globe orthographic, World Equal Earth), the anomaly
// raster, contours, jet, basemap, legend, overlays, and the gestures that move them. Draws only when something changed (no
// idle animation frames). See compose.js for the frame pipeline; globe.js and versor.js for the rotation maths.
import { store, bus } from '../state.js';
import * as data from '../data/index.js';
import { toGrid, bilinear } from '../data/grid.js';
import { makeScene, needed, plan, domainFor } from './compose.js';
import { SLICE_MS } from './sample.js';
import { IDENTITY, clampXf, sameXf, isDefaultXf, domainBoxAt, regionalSpinLimits, spinForDrag, worldLimits, dampOver, ZOOM_MAX, padKey, NO_PAD, NH_TILT_MAX } from './view.js';
import { dragRotate, inertia, rotateForward, solveSpinTilt } from './globe.js';
import { loadBasemap, basemapTier, basemapRev, onPathsReady } from './basemap.js';
import { theme as themeTokens } from './theme.js';
import { VIEWS } from '../contract.js';
import { keepOutRev, onKeepOut } from './annotate.js';

const FADE_MS = 300;
const LAYER_STEP_MS = 8; // a base layer step runs while a frame has spent less than this drawing its layers (ms on the page clock)
// A rotating frame is composed at a share of the device resolution that follows its measured cost: it starts at ROTATE_START (half, on a
// 2x screen) and steps down the list while its recent cost is over ROTATE_SLOW_MS, and up while it is under ROTATE_FAST_MS. Never under
// 0.7 px per CSS px.
const ROTATE_STEPS = [1, 0.85, 0.7, 0.6, 0.5, 0.42, 0.35], ROTATE_START = 0.5, ROTATE_MIN_SC = 0.7, ROTATE_SLOW_MS = 20, ROTATE_FAST_MS = 10;
const FRAME_LOG = 600; // frames kept in the frame log
const MAX_DPR = 2; // 3x phones draw at 2x: a third of the pixels, hairlines stay crisp
const REST_MS = 150; // rest quality returns this long after the last input
const SPLIT_ABOVE_MS = 18, UNSPLIT_BELOW_MS = 12; // a motion step that costs more than the first, or less than the second, is split in two frames, or not (see composeFrame)
const SPRING_MS = 220; // a drag past a pan limit springs back in this long
const TAP_PX = 6, TAP_MS = 600, DOUBLE_TAP_MS = 320, DOUBLE_TAP_PX = 30;
const KEY_DEG = 5; // arrows rotate or pan by this many degrees
const ease = (u) => 1 - (1 - u) ** 3;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const REDRAW_KEYS = ['t', 'view', 'theme', 'lens', 'overlays', 'ground', 'colors', 'range', 'focus'];
const ROTATES = (v) => v === 'nh' || v === 'gl' || v === 'wm' || v === 'np'; // every view turns: a changed rotation is redrawn, never transformed
const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const rot3 = (r) => [r?.[0] || 0, r?.[1] || 0, r?.[2] || 0];
const canvasBytes = (c) => (c ? c.width * c.height * 4 : 0);
const copyXf = (x) => ({ k: x.k, tx: x.tx, ty: x.ty, rot: rot3(x.rot) });
const sameRot = (a, b) => a.rot[0] === b.rot[0] && a.rot[1] === b.rot[1] && (a.rot[2] || 0) === (b.rot[2] || 0);
/** The part of the store that changes what a frame shows, as one string (both frame-cache keys use it). */
const looks = (s) => `${s.view}|${s.theme}|${s.lens}|${s.ground}|${s.colors}|${s.range}|${JSON.stringify(s.overlays)}`;

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const scene = makeScene();
  const frame = typeof document !== 'undefined' ? document.createElement('canvas') : canvas;
  const frameCtx = frame.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  let xf = IDENTITY(); // committed pan/zoom/rotation
  let live = null; // gesture or animation in flight
  let frameXf = null; // where the last composed frame sits: its transform and placement (see placed)
  let shown = null; // what the screen canvas shows: its placement, `turn` when it is a frame at rotate quality
  let frameKey = '', lastKey = '', lastExact = false, gen = 0;
  let pad = { top: 0, right: 0, bottom: 0, left: 0 };
  const overlays = [];
  let raf = 0, anim = 0, lastView = store.get().view, destroyed = false, restTimer = 0, coast = null;
  let firstFieldAt = 0, ensureKey = '', warmKey = '';
  const counters = { frames: 0, composes: 0, frameMs: 0, overlayMs: 0, blitMs: 0, quality: 'rest', lastInputAt: 0, restStartedAt: 0 };
  const frameLog = []; // the last FRAME_LOG frames: {ms, quality, composed, crisp, stages}, for the perf gate (tests/perf) and a real phone's report
  let resetBtn = null, resetOwned = false, lastDefault = true;
  let rotIdx = -1, rotEma = 0; // see ROTATE_STEPS
  let splitMotion = false, motionPhaseA = false, stepMs = 0, prepared = null, composeStale = false, directDrawn = false, lastDirect = false, directKey = ''; // see SPLIT_ABOVE_MS
  let probeFlush = false; // the perf gate: a frame's cost includes running its recorded drawing (a canvas defers it, and a phone's GPU runs it off the page's thread)

  // ---------- sizing ----------
  function resize() {
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width || canvas.clientWidth || canvas.width)), h = Math.max(1, Math.round(r.height || canvas.clientHeight || canvas.height));
    const d = Math.min(MAX_DPR, Math.max(1, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1));
    if (w === W && h === H && d === dpr && canvas.width === Math.round(w * d) && canvas.height === Math.round(h * d)) return;
    W = w; H = h; dpr = d;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    frame.width = canvas.width; frame.height = canvas.height;
    frameXf = null; shown = null; lastDirect = false; lastKey = '';
    xf = clampX(xf);
    scene.clearLayers();
    requestDraw();
    emitView();
  }

  // ---------- views and limits ----------
  const state = () => store.get();
  const viewNow = (x = live || xf) => scene.viewFor(state().view, W, H, x, pad);
  const rectSize = () => ({ cx: pad.left + (W - pad.left - pad.right) / 2, cy: pad.top + (H - pad.top - pad.bottom) / 2 });
  const npDomain = () => data.getManifest()?.domains?.[VIEWS.np] || null;
  const baseOf = (viewId, w = W, h = H, p = pad) => scene.viewFor(viewId, w, h, IDENTITY(), p).base;
  /** World pans inside the Equal Earth outline: its box and the free frame it was fitted into (a turn of the meridian leaves both as they are). */
  const worldFor = (viewId, w = W, h = H, p = pad) => (viewId === 'wm' ? worldLimits(baseOf(viewId, w, h, p)) : null);
  /**
   * Regional: the central meridian turns only as far as the data domain still covers the canvas from side to side (regionalSpinLimits);
   * pan goes until the turned domain's edge reaches the frame's edge. Without a manifest it neither turns nor pans past the canvas.
   */
  function clampRegional(x) {
    const k = Math.min(ZOOM_MAX, Math.max(1, x.k)), dom = npDomain();
    if (!dom) return clampXf({ ...x, rot: [0, 0, 0] }, W, H);
    const base = baseOf('np');
    let lam = Math.max(-90, Math.min(90, x.rot[0] || 0));
    const t = clampXf({ ...x, k, rot: [lam, 0, 0] }, W, H, domainBoxAt(base, dom, lam));
    const [lo, hi] = regionalSpinLimits(base, dom, k, t.tx);
    lam = Math.max(lo, Math.min(hi, lam));
    return clampXf({ ...x, k, tx: t.tx, rot: [lam, 0, 0] }, W, H, domainBoxAt(base, dom, lam));
  }
  const clampX = (x, viewId = state().view) => {
    if (!W) return x;
    if (viewId === 'np') return clampRegional(x);
    if (viewId === 'nh') x = { ...x, rot: [x.rot[0], Math.max(-NH_TILT_MAX, Math.min(NH_TILT_MAX, x.rot[1])), 0] };
    if (viewId === 'wm') x = { ...x, rot: [wrap180(x.rot[0]), 0, 0] };
    const wl = worldFor(viewId);
    return wl ? clampXf(x, W, H, wl.box, wl.frame) : clampXf(x, W, H);
  };
  /** Regional: the most screen px a degree of turn moves any point in the frame (the conic turns about its apex, so the bottom corners move most). */
  function pxPerDeg(x) {
    const mv = viewNow(x), { cx, cy } = rectSize();
    let best = 0;
    for (const xy of [[cx, cy], [0, H], [W, H], [cx, H], [0, 0], [W, 0]]) {
      const c = mv.invert(xy), a = c && mv.project([c[0] - 0.5, c[1]]), b = c && mv.project([c[0] + 0.5, c[1]]);
      if (a && b) best = Math.max(best, Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    return best > 1e-6 ? best : 1;
  }
  /** A drag past a limit moves the map by a damped amount, never more than a few px (a Regional turn too, measured in px). */
  function softClamp(x) {
    const c = clampX(x);
    const out = { ...x, k: c.k, tx: c.tx + dampOver(x.tx - c.tx), ty: c.ty + dampOver(x.ty - c.ty), rot: c.rot.slice() };
    if (state().view === 'np' && x.rot[0] !== c.rot[0]) { const per = pxPerDeg(c); out.rot = [c.rot[0] + dampOver((x.rot[0] - c.rot[0]) * per) / per, 0, 0]; }
    return out;
  }

  // ---------- drawing ----------
  function chrome(mv, s, sc = dpr) {
    ctx.setTransform(sc, 0, 0, sc, 0, 0);
    const proj = (ll) => mv.project(ll);
    const x = live || xf;
    const info = { ...s, width: W, height: H, dpr: sc, k: x.k, rot: x.rot };
    const t0 = now();
    for (const fn of overlays.slice()) { try { fn(ctx, proj, info); } catch (e) { console.error('overlay failed', e); } }
    counters.overlayMs = now() - t0;
  }
  /** Close a frame: its script cost, and the stage timings of the compose it ran (zero for a frame that only moved the last one). */
  function endFrame(t0, composed, baseMs = 0) {
    if (probeFlush) { const tf = now(); try { ctx.getImageData(0, 0, 1, 1); } catch { /* a tainted or lost canvas */ } counters.blitMs += now() - tf; } // the frame's recorded drawing runs now, inside the frame's cost
    const ms = now() - t0, st = scene.stats;
    counters.frames++; counters.frameMs = ms;
    if (counters.quality === 'motion' || motionPhaseA) {
      if (motionPhaseA) { stepMs = ms; } // the first half of a split step: its cost waits for the second
      else if (composed) { stepMs += ms; splitMotion = splitMotion ? stepMs > UNSPLIT_BELOW_MS : stepMs > SPLIT_ABOVE_MS; stepMs = 0; }
    }
    const stages = composed
      ? { base: st.baseMs, raster: st.rasterMs + st.rasterPaintMs, contour: st.contourMs + st.contourPaintMs, label: st.labelMs, marks: st.marksMs, overlay: counters.overlayMs, cached: st.layerBlitMs, blit: counters.blitMs }
      : { base: baseMs, raster: motionPhaseA ? st.rasterMs + st.rasterPaintMs : 0, contour: 0, label: 0, marks: 0, overlay: counters.overlayMs, cached: 0, blit: counters.blitMs };
    logFrame({ ms, quality: motionPhaseA ? 'motion' : counters.quality, composed, crisp: composed && !motionPhaseA && counters.quality === 'rest' && !scene.hasPending(), stages });
    counters.blitMs = 0; motionPhaseA = false;
  }
  function logFrame(f) { frameLog.push(f); if (frameLog.length > FRAME_LOG) frameLog.shift(); }

  const fadeQ = () => (!firstFieldAt || reducedMotion() ? 32 : Math.round(Math.min(1, (performance.now() - firstFieldAt) / FADE_MS) * 32));
  /** True while the time axis moves (playback, or a step or scrub in the last REST_MS): frames are composed at 'motion' quality. */
  let lastT = store.get().t, tChangedAt = -1e9, motionTimer = 0;
  function timeMoving(s) {
    if (s.t !== lastT) { lastT = s.t; tChangedAt = now(); }
    return !!s.playing || now() - tChangedAt < REST_MS;
  }
  function composeFrame(s, x, q, moving, exact = false) {
    const mv = scene.viewFor(s.view, W, H, x, pad);
    composeStale = false; directDrawn = false;
    let direct = false;
    frameCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    mv.quality = 'rest';
    // A view that only moved (same look, a frame already on screen) draws its base layers a few steps a frame and keeps showing the
    // old frame, moved, until they are done; a first frame, a new look or an exact request draws them at once.
    // (a frame is on screen when the cache holds one, or the last playing step drew straight onto the canvas: then its look is directKey)
    const layerMs = exact || !(frameXf || lastDirect) || (frameXf ? frameKey : directKey) !== looks(s) ? Infinity : LAYER_STEP_MS;
    const common = { s, dpr, rasterScale: dpr >= 2 ? 0.5 : 0.8, alpha: ease(q / 32), exact, layerMs };
    let drewField, pending;
    if (moving) {
      // Playing or scrubbing (spec 4.2, 4.3): the half-size bilinear raster, synchronously, with contours (recomputed at most ten
      // times a second inside compose) and labels. Never the coarse-then-pop of a restarted rest job on every time step.
      abandonRest();
      let layersPending;
      const mOpts = { ...common, quality: 'motion' };
      // A step that costs more than SPLIT_ABOVE_MS (a slow phone) is two frames: the raster is sampled in the first and the frame is
      // composed from it in the second, so no frame carries both. The second frame draws the time the first sampled, even when the clock
      // has moved on (a clock that moves every frame would otherwise never find its raster ready); the frame after it is composed again
      // from the then current time. Fast devices, and a first frame, are not split.
      if (splitMotion && !exact && (frameXf || lastDirect)) {
        if (prepared && prepared.view === s.view && prepared.look === looks(s) && prepared.t !== s.t) { mOpts.s = { ...s, t: prepared.t }; composeStale = true; }
        if (!scene.motionReady(mv, mOpts)) { prepared = { view: s.view, look: looks(s), t: s.t }; mOpts.s = s; composeStale = false; scene.prepareMotion(mv, mOpts); motionPhaseA = true; requestDraw(); return null; }
        prepared = null;
        mOpts.keepFit = true;
        // The second half draws straight onto the screen canvas: the frame cache is not refreshed (it is dropped, and the first frame of a
        // gesture or the rest frame composes it again), so there is no copy of the whole frame to the screen.
        // Not after a turn: the canvas is still at the turn's smaller backing store and shows its last frame until this one is ready.
        direct = atFullBacking() && (!frameXf || frameKey === looks(s));
      }
      ({ drewField, pending, layersPending } = scene.compose(direct ? ctx : frameCtx, mv, mOpts));
      if (layersPending) { pumpLayers(); return null; }
      pending = false;
      clearTimeout(motionTimer);
      motionTimer = setTimeout(() => { motionTimer = 0; if (!destroyed) requestDraw(); }, REST_MS + 10); // the rest frame follows the last step
    } else {
      // The rest raster is rendered in slices of at most 12 ms (DESIGN-SPEC 4.2): a coarse field now, the crisp one a few frames later.
      let layersPending;
      ({ drewField, pending, layersPending } = scene.compose(frameCtx, mv, { ...common, quality: 'rest', sliceMs: SLICE_MS }));
      if (layersPending) { pumpLayers(); return null; }
    }
    counters.composes++; counters.quality = moving ? 'motion' : 'rest';
    if (pending) pumpRest();
    if (drewField && !firstFieldAt && !reducedMotion()) { firstFieldAt = performance.now(); requestDraw(); }
    else if (drewField && q < 32) requestDraw();
    lastDirect = direct;
    if (direct) { directDrawn = true; frameXf = null; frameKey = ''; directKey = looks(s); return mv; }
    frameXf = placed(x, mv);
    frameKey = looks(s);
    return mv;
  }

  /** The base layers of the view are being drawn a few steps a frame: draw again on the next one. */
  let layersRaf = 0;
  function pumpLayers() {
    if (layersRaf || destroyed) return;
    layersRaf = requestAnimationFrame(() => { layersRaf = 0; if (!destroyed) requestDraw(true); });
  }
  /**
   * The canvas' backing store is `sc` device px per CSS px (the page scales it to its box). Only a rotating frame uses less than the
   * full dpr (see drawTurn); everything else draws at the full one. Resizing a canvas clears it, so fullBacking() is called only by code
   * that paints the whole canvas next.
   */
  function setBacking(sc) {
    const w = Math.max(1, Math.round(W * sc)), h = Math.max(1, Math.round(H * sc));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }
  const fullBacking = () => setBacking(dpr);
  const atFullBacking = () => canvas.width === Math.round(W * dpr) && canvas.height === Math.round(H * dpr);

  /**
   * Transform `x` as a placement: its rotation, and the scale `s` and origin (x, y) it gives the view's projection. The placement includes
   * the padding the view is fitted into, so two frames of one rotation differ by a scale and a shift whatever the padding of each.
   */
  function placed(x, mv = scene.viewFor(state().view, W, H, x, pad)) {
    const { scale, translate } = mv.base;
    return { rot: rot3(x.rot), s: x.k * scale, x: x.k * translate[0] + x.tx, y: x.k * translate[1] + x.ty };
  }
  const samePlace = (a, b) => sameRot(a, b) && a.s === b.s && a.x === b.x && a.y === b.y;

  /**
   * The last composed frame, moved to where the view is now, with the overlays: what is shown while the new frame is not ready. Only a frame
   * of the same rotation can be moved there; without one the screen keeps what it shows (a direct frame, or the last frame of a turn).
   */
  function blitMoved(x, s) {
    if (!frameXf || !sameRot(frameXf, x)) return;
    fullBacking();
    const at = placed(x), r = at.s / frameXf.s, th = themeTokens(s.theme), tb = now();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = th.ocean; ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (r === 1) {
      // a pan: whole device pixels, so the frame is copied, not resampled (a copy at a fractional offset is a smoothed draw, about 4.5 times dearer)
      ctx.setTransform(1, 0, 0, 1, Math.round(dpr * (at.x - frameXf.x)), Math.round(dpr * (at.y - frameXf.y)));
      ctx.imageSmoothingEnabled = false;
    } else ctx.setTransform(r, 0, 0, r, dpr * (at.x - r * frameXf.x), dpr * (at.y - r * frameXf.y));
    ctx.drawImage(frame, 0, 0);
    ctx.imageSmoothingEnabled = true;
    counters.blitMs += now() - tb;
    chrome(scene.viewFor(s.view, W, H, x, pad), s);
    shown = at;
  }

  /** Run the sliced rest raster on successive animation frames; when it is done the frame is composed again from it. */
  let pumpRaf = 0;
  function pumpRest() {
    if (pumpRaf || destroyed) return;
    pumpRaf = requestAnimationFrame(() => {
      pumpRaf = 0;
      if (destroyed) return;
      const t0 = now(), r = scene.stepPending(SLICE_MS);
      // a slice is a frame's script cost too: the post-gesture rest raster is in the frame log, not only the composes that bracket it
      logFrame({ ms: now() - t0, quality: 'rest', composed: false, slice: true, stages: { base: 0, raster: now() - t0, contour: 0, label: 0, marks: 0, overlay: 0, cached: 0, blit: 0 } });
      if (r.done) gen++;
      if (r.pending) pumpRest(); else { lastKey = ''; requestDraw(); } // done, or another compose (a share image) cancelled the job: compose again, which shows it or starts it anew
    });
  }
  // The coarse frame on screen is then not the finished one: without lastKey dropped, a gesture that ends where it began would find it a cache hit and keep it.
  function abandonRest() { if (scene.hasPending()) lastKey = ''; if (pumpRaf) { cancelAnimationFrame(pumpRaf); pumpRaf = 0; } scene.cancelPending(); }
  /** The public draw(): the committed view at full quality, synchronously, so a rest raster in progress is finished now. */
  function drawNow() {
    draw(true);
    if (destroyed || !scene.hasPending()) return;
    if (pumpRaf) { cancelAnimationFrame(pumpRaf); pumpRaf = 0; }
    if (scene.stepPending(Infinity).done) { gen++; frameXf = null; lastDirect = false; lastKey = ''; draw(true); }
  }

  /** Full-quality draw of the committed view, synchronously. */
  function draw(exact = false, layersOnly = false) {
    if (destroyed) return;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (!W) resize();
    const t0 = now(), s = state();
    counters.overlayMs = 0; // a frame that paints nothing has no overlay cost
    if (s.view !== lastView) { lastView = s.view; xf = IDENTITY(); live = null; frameXf = null; shown = null; lastDirect = false; }
    if (!exact && needsTurn(s)) { drawTurn(xf, s, t0); requestDraw(); return; }
    const moving = timeMoving(s), q = fadeQ(), key = [moving ? 'm' : 'r', basemapTier(), basemapRev(), keepOutRev(), s.t, s.lens, looks(s), s.focus ? `${s.focus.lon},${s.focus.lat},${s.focus.label}` : '', data.dataVersion(), W, H, dpr, xf.k, xf.tx, xf.ty, xf.rot[0], xf.rot[1], xf.rot[2], gen, q].join('|');
    // callers may ask for a draw twice for one change: compose once, blit and draw overlays each time
    const hit = !!frameXf && key === lastKey && (lastExact || !exact);
    // Moving the old frame costs a scaled copy of the whole screen, and a layer step about as much again. So a view that jumped (a refit, a
    // step of the zoom buttons) is first shown moved, on a frame of its own, and its layers are drawn after it. While they are drawn the
    // screen already shows the old frame in its place: it is painted again only when something other than the layers asked for a draw.
    const inPlace = !!shown && !shown.turn && samePlace(shown, placed(xf));
    const canMove = !!frameXf && frameKey === looks(s) && sameRot(frameXf, xf);
    if (!hit && !exact && !moving && canMove && !inPlace && !scene.layersReady(scene.viewFor(s.view, W, H, xf, pad), s, dpr)) {
      blitMoved(xf, s); pumpLayers(); endFrame(t0, false);
      return;
    }
    const mv = hit ? scene.viewFor(s.view, W, H, xf, pad) : composeFrame(s, xf, q, moving, exact);
    if (!mv) { // nothing composed: the layers are still being drawn (pumpLayers draws again), or this was the first half of a split step, which draws nothing
      if (!motionPhaseA && !(layersOnly && inPlace)) blitMoved(xf, s);
      endFrame(t0, false, scene.stats.baseMs);
      return;
    }
    lastKey = composeStale ? '' : key; if (!hit) lastExact = exact; composeStale = false; // a frame composed for an earlier time is not the frame for this key
    if (directDrawn) directDrawn = false; // already on the screen canvas
    else {
      const tb = now();
      fullBacking();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'copy'; // the frame is opaque and replaces what is there: no blending
      ctx.drawImage(frame, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      counters.blitMs += now() - tb;
    }
    chrome(mv, s);
    shown = placed(xf, mv);
    prefetch(s);
    endFrame(t0, !hit);
  }

  /**
   * Draw while a gesture or animation moves. Pan and zoom transform the last composed frame (a similarity) with the overlays
   * live. A rotating globe or hemisphere cannot be transformed: it redraws every frame at rotate quality (coarse raster, thinned 110 m
   * coast, 16 px lookup mesh into preallocated buffers), straight onto the screen canvas whose backing store is made half the device
   * resolution on a 2x screen for the gesture (a quarter of the pixels to fill and stroke, and the page upscales it for free: no
   * frame of ours is drawn into another). Rest quality follows REST_MS after the last input at the full resolution.
   */
  const rotateSteps = () => {
    const steps = ROTATE_STEPS.filter((r) => dpr * r >= ROTATE_MIN_SC - 1e-9);
    if (rotIdx < 0) rotIdx = dpr >= 2 && steps.includes(ROTATE_START) ? steps.indexOf(ROTATE_START) : 0;
    rotIdx = Math.min(rotIdx, steps.length - 1);
    return steps;
  };
  /**
   * The first rotating frame of a gesture runs code that has not run for a while (the raster loop is optimised by the engine only after
   * a few runs) and allocates its buffers: about three times a steady frame. A press on a rotating view composes one such frame into a
   * scratch canvas first, before the finger has moved, so the first frame that is seen is a warm one. It is logged as a frame.
   */
  let warmCv = null, warmedAt = -1e9;
  function warmRotate() {
    const s = state();
    if (!ROTATES(s.view) || !W || now() - warmedAt < 4000 || scene.hasPending()) return; // composing would cancel a rest raster in progress, and a tap needs that one
    warmedAt = now();
    const t0 = now(), steps = rotateSteps(), sc = dpr * steps[rotIdx], w = Math.max(1, Math.round(W * sc)), h = Math.max(1, Math.round(H * sc));
    if (!warmCv) warmCv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
    if (warmCv.width !== w || warmCv.height !== h) { warmCv.width = w; warmCv.height = h; }
    const wctx = warmCv.getContext('2d'), mv = scene.viewFor(s.view, W, H, live || xf, pad);
    wctx.setTransform(sc, 0, 0, sc, 0, 0);
    mv.quality = 'rotate';
    try { scene.compose(wctx, mv, { s, dpr: sc, rasterScale: 0.25, low: true, quality: 'rotate' }); } catch (e) { console.warn('rotate warm-up failed', e.message); } finally { mv.quality = 'rest'; }
    const st = scene.stats, ms = now() - t0;
    logFrame({ ms, quality: 'rotate', composed: true, warm: true, stages: { base: st.baseMs, raster: st.rasterMs + st.rasterPaintMs, contour: 0, label: 0, marks: 0, overlay: 0, cached: 0, blit: 0 } });
  }
  /** One frame at rotate quality, straight onto the screen canvas. */
  function drawTurn(x, s, t0) {
    const steps = rotateSteps(), mv = scene.viewFor(s.view, W, H, x, pad), sc = dpr * steps[rotIdx];
    setBacking(sc);
    ctx.setTransform(sc, 0, 0, sc, 0, 0);
    mv.quality = 'rotate';
    try { scene.compose(ctx, mv, { s, dpr: sc, rasterScale: 0.25, low: true, quality: 'rotate' }); } finally { mv.quality = 'rest'; }
    counters.composes++; counters.quality = 'rotate';
    chrome(mv, s, sc);
    shown = { ...placed(x, mv), turn: true };
    endFrame(t0, true);
    rotEma = rotEma ? 0.7 * rotEma + 0.3 * counters.frameMs : counters.frameMs;
    if (rotEma > ROTATE_SLOW_MS && rotIdx < steps.length - 1) { rotIdx++; rotEma = 0; } else if (rotEma < ROTATE_FAST_MS && rotIdx > 0) { rotIdx--; rotEma = 0; }
    emitView();
  }
  /**
   * Does the committed view need a frame at rotate quality before its rest frame? When it has turned from the last composed frame and the
   * screen does not show it yet: the rest frame's base layers take several frames to draw, and no older frame can be moved to the new rotation.
   */
  function needsTurn(s) {
    if (!shown || !(frameXf || lastDirect) || (frameXf ? frameKey : directKey) !== looks(s)) return false; // the rest frame is drawn at once
    if (frameXf && sameRot(frameXf, xf)) return false;
    return shown.turn ? !samePlace(shown, placed(xf)) : !sameRot(shown, xf);
  }
  function drawLive() {
    const t0 = now(), s = state(), x = live;
    if (ROTATES(s.view) && !sameRot(x, frameXf || xf)) { drawTurn(x, s, t0); return; }
    if (!frameXf || frameKey !== looks(s)) { draw(!frameXf); if (!live) return; } // no frame to move (a split playing step drew straight to the screen): one exact frame first
    blitMoved(x, s);
    endFrame(t0, false);
    emitView();
  }

  let asked = false; // someone other than pumpLayers wants this draw: the overlays may have changed
  function requestDraw(forLayers = false) {
    if (forLayers !== true) asked = true;
    if (raf || destroyed) return;
    raf = requestAnimationFrame(() => { const forLayersOnly = !asked; raf = 0; asked = false; if (live) drawLive(); else draw(false, forLayersOnly); });
  }

  // ---------- view change event and the Reset view button ----------
  let emitted = '';
  function emitView() {
    if (destroyed || !W) return;
    const x = live || xf, def = isDefaultXf(x);
    const key = [state().view, x.k.toFixed(4), x.tx.toFixed(1), x.ty.toFixed(1), x.rot[0].toFixed(2), x.rot[1].toFixed(2), x.rot[2].toFixed(2)].join('|');
    if (key === emitted) return;
    emitted = key;
    const mid = viewNow(x).invert([W / 2, H / 2]);
    bus.emit('map:viewchange', { view: state().view, k: x.k, tx: x.tx, ty: x.ty, rot: x.rot.slice(), centre: mid ? { lon: mid[0], lat: mid[1] } : null, isDefault: def });
    syncReset(def);
  }
  function syncReset(def) {
    if (typeof document === 'undefined') return;
    if (!resetBtn) {
      if (def) return;
      resetBtn = document.getElementById('btn-reset');
      if (!resetBtn) { // the shell has none yet: make a visible one
        resetBtn = document.createElement('button');
        resetBtn.type = 'button'; resetBtn.id = 'btn-reset'; resetBtn.className = 'btn'; resetBtn.textContent = 'Reset view';
        resetBtn.style.cssText = 'position:absolute;right:12px;top:64px;z-index:6;min-width:44px;min-height:44px;padding:0 14px;cursor:pointer;font:600 13px/1 system-ui,sans-serif;border-radius:10px;border:1px solid currentColor;background:rgba(20,24,30,.82);color:#f4f6f8;pointer-events:auto';
        (canvas.parentElement || document.body).appendChild(resetBtn);
        resetOwned = true;
      }
      resetBtn.addEventListener('click', onResetClick);
    }
    resetBtn.hidden = def; lastDefault = def;
  }
  const onResetClick = () => { api.resetView(); };

  // ---------- data ----------
  function prefetch(s) {
    const m = data.getManifest();
    if (!m) return;
    const key = [s.view, s.lens, Math.floor(s.t / 6), m.run].join('|');
    if (key === ensureKey) return;
    ensureKey = key;
    const need = needed(s, m);
    for (const [f, d] of need) {
      for (const t of [s.t, s.t + 24]) data.ensure(f, d, t).catch((e) => console.warn('chunk load failed', f, d, e.message));
    }
    const wk = need.map((n) => n.join(':')).join(',') + '|' + m.run;
    if (wk !== warmKey) { // then the rest of the loop, quietly, one field at a time
      warmKey = wk;
      (async () => { for (const [f, d] of need) { try { await data.ensureAll(f, d); } catch (e) { console.warn('chunk load failed', f, d, e.message); } } })();
    }
  }

  // ---------- pan / zoom / rotate ----------
  function zoomAbout(x0, px, py, factor) {
    const k = Math.min(ZOOM_MAX, Math.max(1, x0.k * factor)), q = k / x0.k;
    return clampX({ ...x0, k, tx: px - (px - x0.tx) * q, ty: py - (py - x0.ty) * q });
  }
  function stopMotion() {
    cancelAnimationFrame(anim); anim = 0;
    if (coast) { const c = coast; coast = null; c.cancel(); }
    clearTimeout(restTimer); restTimer = 0;
  }
  function setLive(next) { live = next; abandonRest(); requestDraw(); } // new input abandons a rest raster in progress
  /** Rest quality returns REST_MS after the last input. */
  function scheduleRest() {
    clearTimeout(restTimer);
    counters.lastInputAt = now();
    restTimer = setTimeout(() => { restTimer = 0; counters.restStartedAt = now(); commit(); }, REST_MS);
  }
  function commit() {
    if (!live) { draw(); return; }
    xf = clampX(live); live = null;
    draw();
    emitView();
  }
  function animateTo(target, ms) {
    stopMotion();
    target = clampX(target);
    if (!ms || reducedMotion() || !W) { live = null; xf = target; draw(); emitView(); return Promise.resolve(); }
    const from = live || xf, t0 = performance.now();
    return new Promise((resolve) => {
      const step = (tNow) => {
        const u = Math.min(1, (tNow - t0) / ms), e = ease(u);
        live = { k: from.k + (target.k - from.k) * e, tx: from.tx + (target.tx - from.tx) * e, ty: from.ty + (target.ty - from.ty) * e,
          rot: [0, 1, 2].map((i) => from.rot[i] + (i === 0 ? wrap180(target.rot[0] - from.rot[0]) : target.rot[i] - from.rot[i]) * e) }; // the short way round
        if (u < 1) { drawLive(); anim = requestAnimationFrame(step); }
        else { anim = 0; live = target; commit(); resolve(); }
      };
      anim = requestAnimationFrame(step);
    });
  }
  /**
   * The transform that puts a place in the middle of the free area at zoom `zoom`. The globe turns the place to its centre first;
   * with `turn` every view does (Center here): the Hemisphere spins and tilts toward it (no further than 30N), World and Regional
   * turn their central meridian to it (Regional only as far as its data covers the frame). Then the middle pans to the place.
   */
  function xfCentred(lat, lon, zoom, x0 = xf, turn = false) {
    const s = state(), k = zoom ?? Math.max(x0.k, 1.5);
    let rot = x0.rot;
    const base = scene.viewFor(s.view, W, H, IDENTITY(), pad).base.rotate;
    if (s.view === 'gl') rot = [wrap180(-lon - base[0]), -lat - base[1], 0]; // rotate the place to the middle of the globe first, then pan the middle to the middle of the free area
    else if (turn && s.view === 'nh') rot = [wrap180(-lon - base[0]), Math.max(0, Math.min(NH_TILT_MAX, -lat - base[1])), 0];
    else if (turn && base) rot = [wrap180(-lon - base[0]), 0, 0];
    const { cx, cy } = rectSize();
    let out = x0;
    for (let i = 0; i < 2; i++) { // Regional: a turn its limits cut short is panned from where it stopped
      const b = scene.viewFor(s.view, W, H, { k: 1, tx: 0, ty: 0, rot }, pad).project([lon, lat]);
      if (!b) return out;
      out = clampX({ k, tx: cx - k * b[0], ty: cy - k * b[1], rot });
      if (out.rot[0] === rot[0] && out.rot[1] === rot[1]) break;
      rot = out.rot;
    }
    return out;
  }

  /**
   * Where a one-pointer drag from `from` to `to` takes the transform `b`. Globe: the point under `from` stays under `to` (versor
   * drag, any zoom). Hemisphere: the same with spin and tilt only (no roll): it spins about the pole and tilts its centre off it,
   * either way across it, as far as 30N; a grab off the disc spins about the pole; zoomed, what the tilt limit leaves over pans. World and Regional: the
   * horizontal component turns the central meridian under the pointer (World all the way round, Regional while its data covers
   * the frame) and the vertical component pans. `soft` damps what passes a limit (a live drag); inertia clamps hard.
   */
  function dragStep(b, from, to, soft) {
    const view = state().view;
    if (view === 'gl') {
      const mv = scene.viewFor('gl', W, H, b, pad); mv.apply();
      const r1 = dragRotate(mv.base.proj, from, to, mv.rotation()), r0 = mv.base.rotate;
      return { ...b, rot: [wrap180(r1[0] - r0[0]), r1[1] - r0[1], wrap180(r1[2] - (r0[2] || 0))] };
    }
    if (view === 'nh') {
      const mv = scene.viewFor('nh', W, H, b, pad), r0 = mv.rotation(), base = mv.base.rotate;
      const g = mv.invert(from), h = mv.invert(to);
      let x;
      if (g && h) {
        // a step that would spin the map more than 90 degrees (the place crossing the middle at the tilt limit) keeps the spin instead
        const r1 = solveSpinTilt(g, rotateForward(r0, h), r0[1], -90 - NH_TILT_MAX, -90 + NH_TILT_MAX, r0[0], 90);
        x = { ...b, rot: [wrap180(r1[0] - base[0]), r1[1] - base[1], 0] };
        if (b.k > 1) { // what the tilt limit leaves over pans
          const q = scene.viewFor('nh', W, H, x, pad).project(g);
          if (q) { x.tx += to[0] - q[0]; x.ty += to[1] - q[1]; }
        }
      } else { // off the disc: spin about the pole by the change of bearing
        const c = mv.project([0, 90]) || [W / 2, H / 2];
        const da = wrap180(((Math.atan2(to[1] - c[1], to[0] - c[0]) - Math.atan2(from[1] - c[1], from[0] - c[0])) * 180) / Math.PI);
        x = { ...b, rot: [wrap180(b.rot[0] - da), b.rot[1], 0] };
      }
      return soft ? softClamp(x) : clampX(x);
    }
    if (view === 'wm' || view === 'np') {
      const base = scene.viewFor(view, W, H, IDENTITY(), pad).base;
      const { d, g } = spinForDrag(base, b, from, to);
      const x = { ...b, rot: [view === 'wm' ? wrap180(b.rot[0] + d) : b.rot[0] + d, 0, 0] };
      if (view === 'np') x.rot = (soft ? softClamp(x) : clampX(x)).rot; // the turn first, so the pan below matches where it stopped
      const q = g && scene.viewFor(view, W, H, x, pad).project(g); // a conic turn also moves the place up or down a little
      x.ty = b.ty + (q ? to[1] - q[1] : to[1] - from[1]);
      if (!soft) return clampX(x);
      const c = clampX(x);
      return { ...x, k: c.k, tx: c.tx + dampOver(x.tx - c.tx), ty: c.ty + dampOver(x.ty - c.ty) };
    }
    const x = { ...b, tx: b.tx + to[0] - from[0], ty: b.ty + to[1] - from[1] };
    return soft ? softClamp(x) : clampX(x);
  }

  // pointer gestures
  const pointers = new Map();
  let gestureStart = null, wheelTimer = 0, tapInfo = null, lastTap = null, samples = [];
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const pinch = () => { const [a, b] = [...pointers.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; };
  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    stopMotion();
    warmRotate();
    pointers.set(e.pointerId, local(e));
    try { canvas.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    const base = live || xf;
    gestureStart = { xf: copyXf(base), p: pointers.size === 2 ? pinch() : null, at: local(e) };
    if (pointers.size === 1) { const at = local(e); tapInfo = { x: at[0], y: at[1], t: now(), moved: 0, multi: false }; samples = [{ t: now(), x: at[0], y: at[1] }]; }
    else if (tapInfo) tapInfo.multi = true;
    if (!frameXf) draw();
  }
  function onMove(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, local(e));
    const g = gestureStart;
    if (!g) return;
    if (pointers.size >= 2) {
      if (!g.p) { gestureStart = { xf: copyXf(live || xf), p: pinch(), at: null }; return; }
      const nowP = pinch(), f = nowP.d / (g.p.d || 1);
      let nx = zoomAbout(g.xf, g.p.c[0], g.p.c[1], f);
      nx = clampX({ ...nx, tx: nx.tx + (nowP.c[0] - g.p.c[0]), ty: nx.ty + (nowP.c[1] - g.p.c[1]) });
      setLive(nx);
    } else {
      const [x, y] = local(e);
      if (!g.at) { gestureStart = { xf: copyXf(live || xf), p: null, at: [x, y] }; return; }
      if (tapInfo) { tapInfo.moved = Math.max(tapInfo.moved, Math.hypot(x - tapInfo.x, y - tapInfo.y)); samples.push({ t: now(), x, y }); if (samples.length > 12) samples.shift(); }
      if (tapInfo && !tapInfo.multi && tapInfo.moved < TAP_PX) return; // still a tap: do not nudge the map
      const nx = dragStep(g.xf, g.at, [x, y], true);
      setLive(nx);
      // the Hemisphere follows the pointer step by step, so a place held at the tilt limit slips under it rather than jumps
      if (state().view === 'nh') gestureStart = { xf: copyXf(nx), p: null, at: [x, y] };
    }
  }
  /** Release velocity in px/s from the last ~100 ms of the drag, or zero if the finger had already stopped. */
  function releaseVelocity() {
    const t1 = now(), recent = samples.filter((p) => t1 - p.t <= 110);
    if (recent.length < 2 || t1 - recent[recent.length - 1].t > 80) return { x: 0, y: 0 };
    const a = recent[0], b = recent[recent.length - 1], dt = (b.t - a.t) / 1000;
    return dt > 0.008 ? { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt } : { x: 0, y: 0 };
  }
  function startCoast(v) {
    let cur = null;
    const x0 = live || xf, last = samples[samples.length - 1];
    cur = [last.x, last.y];
    coast = inertia({
      velocity: v, reducedMotion: reducedMotion(),
      onStep(dx, dy) {
        const to = [cur[0] + dx, cur[1] + dy];
        setLive(dragStep(live || x0, cur, to, false));
        cur = to;
      },
      onEnd() { coast = null; scheduleRest(); },
    });
  }
  function onUp(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    if (pointers.size === 0) {
      gestureStart = null;
      const ti = tapInfo; tapInfo = null;
      if (e.type === 'pointerup' && ti && !ti.multi && ti.moved < TAP_PX && now() - ti.t < TAP_MS) { onTap(ti.x, ti.y); return; }
      const x = live || xf;
      if (!sameXf(x, clampX(x))) { animateTo(clampX(x), SPRING_MS); return; } // past a limit: spring back
      const v = e.type === 'pointerup' && ti && !ti.multi ? releaseVelocity() : { x: 0, y: 0 };
      if (Math.hypot(v.x, v.y) > 60) { startCoast(v); return; }
      scheduleRest();
    } else { const base = live || xf; gestureStart = { xf: copyXf(base), p: pointers.size === 2 ? pinch() : null, at: pointers.size === 1 ? [...pointers.values()][0] : null }; }
  }
  function onTap(x, y) {
    if (live) { live = null; requestDraw(); }
    const double = lastTap && now() - lastTap.t < DOUBLE_TAP_MS && Math.hypot(x - lastTap.x, y - lastTap.y) < DOUBLE_TAP_PX;
    lastTap = double ? null : { t: now(), x, y };
    if (double) { animateTo(zoomAbout(xf, x, y, 2), 200); return; }
    const ll = viewNow().invert([x, y]);
    if (ll) bus.emit('map:tap', { x, y, lon: ll[0], lat: ll[1] });
  }
  function onWheel(e) {
    e.preventDefault();
    stopMotion();
    const [x, y] = local(e), f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016));
    if (!frameXf) draw();
    setLive(zoomAbout(live || xf, x, y, f));
    clearTimeout(wheelTimer); wheelTimer = setTimeout(commit, REST_MS);
  }
  // keyboard: arrows pan or rotate by KEY_DEG, + - zoom, 0 resets. Every key used calls preventDefault so the document-level
  // handler (time/keys.js) never also steps time.
  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    const k = e.key, s = state(), x = copyXf(live || xf);
    if (k === '+' || k === '=' || k === '-' || k === '_') {
      e.preventDefault();
      const { cx, cy } = rectSize();
      animateTo(zoomAbout(x, cx, cy, k === '+' || k === '=' ? 1.5 : 1 / 1.5), 160);
      return;
    }
    if (k === '0') { e.preventDefault(); api.resetView(); return; }
    const dirs = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[k];
    if (!dirs) return;
    e.preventDefault();
    stopMotion();
    let next = x;
    if (s.view === 'gl') next = { ...x, rot: [wrap180(x.rot[0] - dirs[0] * KEY_DEG), Math.max(-90, Math.min(90, x.rot[1] - dirs[1] * KEY_DEG)), x.rot[2]] };
    else if (s.view === 'nh') { // left and right spin about the pole; down tilts the centre off the pole toward the bottom of the disc, up back
      next = { ...x, rot: [wrap180(x.rot[0] - dirs[0] * KEY_DEG), x.rot[1] - dirs[1] * KEY_DEG, x.rot[2]] };
    } else if (dirs[0]) { // World and Regional: left and right turn the central meridian, so the view looks that way
      next = { ...x, rot: [x.rot[0] - dirs[0] * KEY_DEG, 0, 0] };
    } else { // up and down: the screen distance of KEY_DEG degrees at the middle of the frame
      const mv = viewNow(x), { cx, cy } = rectSize(), c = mv.invert([cx, cy]);
      if (!c) return;
      const p = mv.project([c[0], Math.max(-85, Math.min(85, c[1] + dirs[1] * KEY_DEG))]);
      if (!p) return;
      next = { ...x, tx: x.tx - (p[0] - cx), ty: x.ty - (p[1] - cy) };
    }
    setLive(clampX(next));
    scheduleRest();
  }
  canvas.style.touchAction = 'none';
  if (!canvas.hasAttribute('tabindex')) canvas.tabIndex = 0;
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('keydown', onKey);

  // ---------- subscriptions ----------
  const unsub = store.subscribe((s, patch) => {
    if (REDRAW_KEYS.some((k) => k in patch)) {
      if ('view' in patch && patch.view !== lastView) { lastView = patch.view; stopMotion(); xf = IDENTITY(); live = null; frameXf = null; shown = null; lastDirect = false; emitView(); }
      requestDraw();
    }
  });
  const offChunk = bus.on('data:chunk', () => requestDraw());
  const offPaths = onPathsReady(() => { if (!destroyed) requestDraw(); }); // a rotated view's 50 m linework landed
  const offManifest = bus.on('data:manifest', () => { scene.clear(); frameXf = null; shown = null; lastDirect = false; gen++; ensureKey = ''; warmKey = ''; firstFieldAt = 0; requestDraw(); });
  const offKeepOut = onKeepOut(() => { if (W) requestDraw(); });
  let ro = null;
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => resize()); ro.observe(canvas); }
  const onWinResize = () => resize();
  if (typeof window !== 'undefined') window.addEventListener('resize', onWinResize);
  const redrawBase = () => { scene.clear(); frameXf = null; shown = null; lastDirect = false; gen++; requestDraw(); };
  loadBasemap('geo/', { onUpgrade: redrawBase }).then(redrawBase).catch((e) => console.warn('basemap failed', e.message)); // 110 m first, the 50 m swap redraws again

  // ---------- public API ----------
  /** The renderTo transform: `opts.xf` ({k, tx, ty, rot}, in the on-screen canvas's px) scaled to the target size. */
  function exportXf(opts, s, width, height) {
    if (opts.xf) {
      const sx = W ? width / W : 1, sy = H ? height / H : 1, x = opts.xf;
      const wl = worldFor(s.view, width, height, NO_PAD);
      return clampXf({ k: x.k ?? 1, tx: (x.tx || 0) * sx, ty: (x.ty || 0) * sy, rot: rot3(x.rot) }, width, height, wl?.box, wl?.frame);
    }
    const { centre = null } = opts;
    if (centre) {
      const mv0 = scene.viewFor(s.view, width, height, IDENTITY()), b = mv0.project([centre.lon, centre.lat]);
      const k = centre.zoom ?? 1.5;
      const wl = worldFor(s.view, width, height, NO_PAD);
      if (b && k > 1) return clampXf({ k, tx: width / 2 - k * b[0], ty: height / 2 - k * b[1], rot: [0, 0, 0] }, width, height, wl?.box, wl?.frame);
    }
    return IDENTITY();
  }
  const api = {
    draw: drawNow, resize,
    setView(id) { if (state().view !== id) store.set({ view: id }); },
    centreOn(lat, lon, ms = 500, zoom = null) { if (!W) resize(); return animateTo(xfCentred(lat, lon, zoom), ms); },
    /** Center here: turn the current view toward a place (see xfCentred) and put it mid-frame at the current zoom. */
    centreHere(lon, lat, ms = 450) { if (!W) resize(); const x = live || xf; return animateTo(xfCentred(lat, lon, x.k, x, true), ms); },
    /** Back to the view's own default: its opening centre, rotation, pan and zoom. */
    resetView(ms = 400) { return animateTo(IDENTITY(), ms); },
    project(ll) { if (!W) resize(); return viewNow().project(ll); },
    invert(xy) { if (!W) resize(); return viewNow().invert(xy); },
    addOverlay(fn) { overlays.push(fn); requestDraw(); return () => { const i = overlays.indexOf(fn); if (i >= 0) overlays.splice(i, 1); requestDraw(); }; },
    /** Reserve screen edges (CSS px), e.g. the phone sheet at the bottom: re-centring targets the middle of what is left. */
    setPadding(p) {
      const next = { top: 0, right: 0, bottom: 0, left: 0, ...p };
      if (padKey(next) === padKey(pad)) return;
      pad = next;
      // The view is fitted into what the sheet and scrubber leave free: refit, and keep a zoomed focus in view.
      lastKey = ''; live = null; scene.clearLayers(); // the old frame stays on screen, moved, while the refitted base layers are drawn a few steps a frame
      const f = state().focus, x = xf;
      if (W && f && Number.isFinite(f.lat) && x.k > 1) xf = xfCentred(f.lat, f.lon, x.k, x); else xf = clampX(x);
      requestDraw();
    },
    /** Current pan/zoom/rotation, for tests and debug: {k, tx, ty, rot: [lambda, phi, gamma]}. */
    getTransform() { return copyXf(live || xf); },
    /** Move to a transform {k, tx, ty, rot} over `ms` (0 = at once), clamped like a gesture. Resolves when it arrives. */
    setTransform(x, ms = 0) { return animateTo({ k: x.k, tx: x.tx, ty: x.ty, rot: rot3(x.rot) }, ms); },
    /** Frame cost and counters: the scene's stage timings, `bytes` (the scene's caches and this renderer's two canvases), plus frameMs (script time of the last frame), frames, composes. */
    stats() { return { ...scene.stats, bytes: scene.bytes() + canvasBytes(frame) + canvasBytes(warmCv), overlayMs: counters.overlayMs, frameMs: counters.frameMs, frames: counters.frames, composes: counters.composes, quality: counters.quality, lastInputAt: counters.lastInputAt, restStartedAt: counters.restStartedAt, width: W, height: H, dpr }; },
    /** The perf gate's switch: end every frame by reading one pixel back, so the frame's cost includes the raster work a canvas defers. */
    setFrameProbe(on) { probeFlush = !!on; },
    /** The last frames' script costs, oldest first: [{ms, quality, composed, crisp (a rest frame with its full raster), stages: {base, raster, contour, label, marks, overlay, cached, blit}}]. `reset` empties the log. */
    frameLog(reset = false) { const out = frameLog.slice(); if (reset) frameLog.length = 0; return out; },
    /** The committed view's MapView (its mesh and lookup caches count toward stats().bytes): for tests and the perf gate. */
    currentView() { if (!W) resize(); return viewNow(); },
    /** The fields behind what is drawn, at a place and the current time: {values: {fieldId: number}, t, signal: 'clear' | 'none'}. */
    sampleAt(lon, lat) {
      const s = state(), m = data.getManifest(), values = {};
      if (m) {
        const p = plan(s, m), ids = new Set([p.anom?.field, p.contour, p.jet, m.fields?.z500sd ? 'z500sd' : null, m.fields?.z500a ? 'z500a' : null].filter(Boolean));
        for (const f of ids) {
          const meta = m.fields?.[f];
          if (!meta) continue;
          const first = domainFor(f, s.view, m), order = [first, ...meta.domains.filter((d) => d !== first)];
          for (const id of order) {
            const dom = m.domains[id], g = dom && toGrid(dom, lon, lat), arr = g && data.fieldAt(f, id, s.t);
            if (!arr) continue;
            const v = bilinear(arr, dom, g[0], g[1], NaN);
            if (Number.isFinite(v)) { values[f] = v; break; }
          }
        }
      }
      const anom = values.z500a / 10, spread = values.z500sd / 10, hasSpread = Number.isFinite(spread);
      // The mean of disagreeing members shrinks toward zero: with the spread known, at least 4 dam and larger than the anomaly, there is no clear signal.
      const signal = !Number.isFinite(anom) || (hasSpread && spread >= 4 && Math.abs(anom) < spread) ? 'none' : 'clear';
      return { values, t: s.t, signal };
    },
    /** Load what renderTo needs for these options (t, view, lens); resolves when decoded. */
    async ensureFor(opts = {}) {
      const s = { ...state(), ...opts };
      await Promise.all(needed(s).map(([f, d]) => data.ensure(f, d, s.t)));
    },
    /**
     * Render one frame into any 2D context at width x height (CSS px, no dpr scaling): basemap, field, contours,
     * jet; no legend, pins or focus ring. Options: t, view, theme, lens, ground, colors, overlays-flags `flags` (default the
     * store), `xf` ({k, tx, ty, rot}: the on-screen transform, so a share keeps a rotated globe), centre {lat, lon, zoom},
     * overlays [fn(ctx, project, state)], rasterScale (default 0.75). `centre` zooms to centre.zoom (default 1.5, 1 = the whole
     * view) and puts the place mid-frame where the view allows. Returns {project, invert} of the drawn view.
     */
    renderTo(c2, opts = {}) {
      const { width, height, overlays: ovs = [], rasterScale = 0.75 } = opts;
      const base = state();
      const s = { ...base, t: opts.t ?? base.t, view: opts.view ?? base.view, theme: opts.theme ?? base.theme, lens: opts.lens ?? base.lens,
        ground: opts.ground ?? base.ground, colors: opts.colors ?? base.colors, range: opts.range ?? base.range,
        overlays: { ...(base.overlays || {}), ...(opts.flags || {}) } };
      const x = exportXf(opts, s, width, height);
      const mv = scene.viewFor(s.view, width, height, x);
      c2.save();
      mv.quality = 'rest';
      scene.compose(c2, mv, { s, dpr: 1, rasterScale, alpha: 1, force: true, quality: 'rest', exact: true });
      const proj = (ll) => mv.project(ll), info = { ...s, width, height, dpr: 1, k: x.k, rot: x.rot };
      for (const fn of ovs) fn(c2, proj, info);
      c2.restore();
      return { project: proj, invert: (xy) => mv.invert(xy) };
    },
    destroy() {
      destroyed = true; cancelAnimationFrame(raf); stopMotion(); abandonRest(); clearTimeout(wheelTimer); clearTimeout(motionTimer); cancelAnimationFrame(layersRaf);
      unsub(); offChunk(); offManifest(); offPaths(); offKeepOut(); ro?.disconnect();
      if (typeof window !== 'undefined') window.removeEventListener('resize', onWinResize);
      canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp); canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel); canvas.removeEventListener('keydown', onKey);
      if (resetBtn) { resetBtn.removeEventListener('click', onResetClick); if (resetOwned) resetBtn.remove(); else resetBtn.hidden = true; }
    },
  };
  return api;
}
