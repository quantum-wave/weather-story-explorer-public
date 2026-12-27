// Bundled basemap (Natural Earth via world-atlas, US Census states via us-atlas): ocean, land, graticule, coastlines,
// borders, US state lines. DESIGN-SPEC 4.4 (W3-02).
//
// Load order (E-D5): the small 110 m files (countries-110m.json: land and borders) load first and the chart draws at once;
// the 50 m files (land-50m, countries-50m) and the US states file load when the browser is idle and swap in, and
// `onUpgrade` tells the renderer to redraw. Each view projects the geometry once into a cached Path2D; the casing and the
// core of a line are two strokes of that one path, and the land fill is its own polygon path (the strokes use a line mesh).
// While the globe rotates (`low`) only the 110 m coastline core is drawn: no borders, no casing.
// Cost (W5-02): projecting the 50 m land, coast and borders is the whole price of a base layer (about 105 ms of d3 for the land, measured
// 2026-11-20 on this Mac; strokes cost under 2 ms). Regional and World are a similarity of one un-zoomed projection (screen = k * base + t),
// so their paths are built once per view size and turn of the meridian, and drawn under a translate and scale: a pan or zoom builds
// nothing. A rotating view, and a turn of Regional or World, cannot do that: its rest frame draws the 110 m linework at once and builds the 50 m paths in slices of at most SLICE_MS in the background, and
// the renderer redraws when they land (`onPathsReady`, `basemapRev`). A synchronous caller (a share image, `renderer.draw()`) sets
// nothing: only the renderer's own rest frames over an older frame are `mv.interim`; everyone else gets the 50 m paths at once.
import { d3, topojson } from '../vendor.js';
import { chartTokens } from './chart-tokens.js';

let geo = null, loading = null, full = null;
const events = [];
const note = (e) => events.push({ e, t: typeof performance !== 'undefined' ? performance.now() : 0 });

const ok = (r) => { if (!r.ok) throw new Error(`basemap ${r.status}`); return r.json(); };
// After the first frame has been requested (one animation frame), then when the browser is idle.
const idle = (fn) => {
  const go = () => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 60));
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go); else go();
};
const interior = (topo, obj) => topojson.mesh(topo, obj, (a, b) => a !== b);
/**
 * The coastline as a line mesh. The land POLYGON is closed along the pole (Antarctica) and cut along the antimeridian, and
 * d3 closes it again wherever a view clips it, so stroking the polygon draws those seams as if they were shoreline. The
 * mesh is the real arcs with the closure segments dropped: any segment lying on the pole (lat <= -89.9) or on the
 * antimeridian (both ends at |lon| >= 179.999). Lines are clipped as lines, so a view's rim is never stroked.
 */
export function coastMesh(topo, obj = topo.objects.land) {
  const m = topojson.mesh(topo, obj), out = [];
  const seam = (a, b) => (a[1] <= -89.9 && b[1] <= -89.9) || (Math.abs(a[0]) >= 179.999 && Math.abs(b[0]) >= 179.999 && a[0] * b[0] > 0);
  for (const line of m.coordinates) {
    let cur = [];
    for (let i = 0; i < line.length; i++) {
      if (i && seam(line[i - 1], line[i])) { if (cur.length > 1) out.push(cur); cur = []; }
      cur.push(line[i]);
    }
    if (cur.length > 1) out.push(cur);
  }
  return { type: 'MultiLineString', coordinates: out };
}

/**
 * Fetch and decode the bundled TopoJSON. Resolves with the 110 m basemap as soon as it is parsed (the first chart can
 * draw); the 50 m files follow when idle. geo: {tier 1|2, land, landLow, borders, states}. `onUpgrade(geo)` runs when
 * the 50 m files have swapped in.
 */
export function loadBasemap(base = 'geo/', { onUpgrade } = {}) {
  if (geo) return Promise.resolve(geo);
  loading ||= fetch(base + 'countries-110m.json').then(ok).then((c) => {
    const landLow = topojson.feature(c, c.objects.land);
    const coastLow = coastMesh(c);
    geo = { tier: 1, land: landLow, landLow, coast: coastLow, coastLow, borders: interior(c, c.objects.countries), states: null };
    note('ready110');
    full = new Promise((resolve) => {
      idle(async () => {
        note('request50');
        const [l, c50, st] = await Promise.all([land50(base), countries50(base), states(base)]);
        const next = { ...geo, tier: l || c50 || st ? 2 : 1, land: l ? l.feature : geo.land, coast: l ? l.mesh : geo.coast, borders: c50 || geo.borders, bordersLow: geo.bordersLow || geo.borders, states: st };
        // the 50 m geometry thinned to a pixel at 5 px per degree: what a view too small for the full 50 m draws (see LOW_PX_PER_DEG)
        try { if (l) { next.landMid = decimate(l.feature); next.coastMid = decimate(l.mesh); } if (c50) next.bordersMid = decimate(c50); } catch (e) { console.warn('basemap mid tier failed', e.message); }
        if (next.tier === 2) { try { await warm(next); } catch (e) { console.warn('basemap 50 m warm-up failed', e.message); } }
        geo = next;
        note('ready50');
        if (onUpgrade) { try { onUpgrade(geo); } catch (e) { console.warn('basemap upgrade handler failed', e.message); } }
        resolve(geo);
      });
    });
    return geo;
  });
  loading.catch(() => { loading = null; });
  return loading;
}
const quiet = (what, p) => p.catch((e) => { console.warn(`basemap ${what} failed`, e.message); return null; });
const land50 = (base) => quiet('land 50 m', fetch(base + 'land-50m.json').then(ok).then((l) => ({ feature: topojson.feature(l, l.objects.land), mesh: coastMesh(l) })));
const countries50 = (base) => quiet('borders 50 m', fetch(base + 'countries-50m.json').then(ok).then((c) => interior(c, c.objects.countries)));
const states = (base) => quiet('states', fetch(base + 'states-10m.json').then(ok).then((s) => interior(s, s.objects.states)));

export const basemapReady = () => geo !== null;
/** 0 before anything is parsed, 1 with the 110 m files, 2 once the 50 m files have swapped in. */
export const basemapTier = () => (geo ? geo.tier : 0);
/** Resolves once the 50 m upgrade has finished (or failed); null before the 110 m files have parsed. */
export const basemapFull = () => full;
/** The decoded geometry, for tests and tools: {tier, land, landLow, borders, states}. */
export const basemapData = () => geo;
/** What happened and when, for the load-order test: [{e: 'ready110' | 'firstDraw110' | 'request50' | 'ready50', t}]. */
export const basemapLog = () => events.slice();
/** Test hook. */
export function setBasemap(g) { geo = g; pathCache.clear(); failed.clear(); }

// ---------- one Path2D per view and layer ----------
const pathCache = new Map();
// fills take the polygons, strokes take the line meshes (no pole or antimeridian closure, no clip-edge stroke)
const objOf = (g, kind) => ({ landRot: (g.landRot ||= decimate(g.landLow, ROT_TOL_DEG)), coastRot: (g.coastRot ||= decimate(g.coastLow, ROT_TOL_DEG)), borderRot: (g.borderRot ||= decimate(g.bordersLow || g.borders, ROT_TOL_DEG)), land: g.land, landLow: g.landLow, landMid: g.landMid, coast: g.coast, coastLow: g.coastLow, coastMid: g.coastMid, border: g.borders, borderLow: g.bordersLow || g.borders, borderMid: g.bordersMid, state: g.states })[kind];
const keep = (key, p) => { pathCache.set(key, p); if (pathCache.size > 24) pathCache.delete(pathCache.keys().next().value); };
let recent = null; // the last view whose rest linework was asked for: the one on screen, which the 50 m warm-up builds first
const LOW_KINDS = new Set(['coastLow', 'landLow', 'borderLow', 'landRot', 'coastRot', 'borderRot']);
const ROT_KINDS = new Set(['landRot', 'coastRot', 'borderRot']); // the 110 m geometry thinned for a rotating frame, and for a frame shown while the real linework is built
const FALLBACK = { land: 'landRot', coast: 'coastRot', border: 'borderRot', landMid: 'landRot', coastMid: 'coastRot', borderMid: 'borderRot' }; // what a rotating view draws until its 50 m (or thinned 50 m) path is built
const MID = { land: 'landMid', coast: 'coastMid', border: 'borderMid' }; // what a view under LOW_PX_PER_DEG draws: the 50 m geometry thinned to a pixel, so the islands the 110 m files lack are still there, down to about a pixel
const IDENT = { k: 1, tx: 0, ty: 0 };
let rev = 0; // counts 50 m paths landed in the background: part of the renderer's frame keys and the base layers' cache key
const readyFns = new Set();
/** Called (with no arguments) each time a background 50 m path has landed, so the renderer can redraw. Returns its unsubscribe. */
export function onPathsReady(fn) { readyFns.add(fn); return () => readyFns.delete(fn); }
export const basemapRev = () => rev;
/** Regional and World: screen = k * base + t at one turn of the meridian, so one path of the un-zoomed projection at that turn serves every pan and zoom. */
const similar = (mv) => (mv.viewId === 'np' || mv.viewId === 'wm') && !!mv.xf && !!mv.base && typeof mv.base.scale === 'number';
/** A base projection by what fits it (the scene may rebuild the object, e.g. after the 50 m swap; its paths stay valid). */
const baseId = (b) => `${b.viewId}|${b.W}|${b.H}|${b.inset}`;
const rotating = (mv) => mv.viewId === 'nh' || mv.viewId === 'gl';
/**
 * Below this many screen px per degree of arc a pixel is 0.2 degree or more, so the 50 m linework (points about 0.05 degree apart) is
 * thinned to MID_TOL_DEG (decimate) before it is projected and stroked: the same shapes, the islands of the 50 m files kept down to about a pixel (the 110 m
 * files drop Hawaii and most small islands), at a fraction of the vertices, which is what stroking costs by.
 */
export const LOW_PX_PER_DEG = 5;
export const MID_TOL_DEG = 0.15;
/** A rotating frame is replaced a sixtieth of a second later: its land and coast are the 110 m geometry thinned to ROT_TOL_DEG, projected every frame. */
export const ROT_TOL_DEG = 1;
/** The kind a view draws for `kind`: the thinned 50 m twin under LOW_PX_PER_DEG, when there is one. */
const resolveKind = (mv, kind) => (geo.tier === 2 && MID[kind] && pxPerDeg(mv) < LOW_PX_PER_DEG && objOf(geo, MID[kind]) ? MID[kind] : kind);
const pxPerDeg = (mv) => (mv.base && mv.xf && mv.base.scale ? (mv.base.scale * mv.xf.k * Math.PI) / 180 : NaN);
/** Regional's clip box [x0, y0, x1, y1] in un-zoomed screen px (set by the scene, for the view's own turn): what can ever be on screen, so the rest is never stroked. */
const clipOf = (mv) => (similar(mv) && mv.viewId === 'np' && mv.clipBox) || null;
/** What a 50 m path of this view needs: Regional's clip box, or for a rotating view (whose path is exact to one rotation) the canvas and a margin. */
export const CLIP_MARGIN = 24;
const clip50 = (mv) => clipOf(mv) || (rotating(mv) && mv.W && mv.H ? [-CLIP_MARGIN, -CLIP_MARGIN, mv.W + CLIP_MARGIN, mv.H + CLIP_MARGIN] : null);
/** What a view's paths depend on: the base, its clip box and the turn of the meridian for a similarity view, the exact xf otherwise. */
const pathsId = (mv) => (similar(mv) ? `b${baseId(mv.base)}|${clipOf(mv) || ''}|${mv.xf.rot?.[0] || 0}` : mv.key);
/** The cache key of a view's path of one kind and tier. */
const keyOf = (mv, kind, tier) => `${pathsId(mv)}|${kind}|${tier}`;
/**
 * A step function of a base layer returns MORE when it has more to draw and must be called again: a long stroke is cut into chunks of
 * about CHUNK_PTS vertices (at line boundaries, one Path2D each), one chunk a step, so the frame that draws it is never longer than a
 * chunk. Stroking costs by vertex (50 m coast: about 3 ms per 1000 vertices on a phone under a 4x throttle).
 */
export const MORE = 'more';
const CHUNK_PTS = 1000;
/** Stroking costs by the length drawn on screen, which grows with the zoom: a zoomed view's chunks hold proportionally fewer vertices. */
const chunkLimit = (mv) => Math.max(250, Math.round(CHUNK_PTS / Math.max(1, mv.xf?.k || 1)));
const STROKE_KINDS = new Set(['coast', 'coastMid', 'border', 'borderMid', 'state']);
/** The Path2Ds a stroked line mesh is split into, and the context d3 draws them through. */
class Chunks {
  constructor(limit = CHUNK_PTS) { this.limit = limit; this.list = [new Path2D()]; this.n = 0; const cur = () => this.list[this.list.length - 1]; this.ctx = { moveTo: (x, y) => cur().moveTo(x, y), lineTo: (x, y) => cur().lineTo(x, y), closePath: () => cur().closePath(), arc: (...a) => cur().arc(...a), rect: (...a) => cur().rect(...a) }; }
  /** A piece (a line) is drawn: start a new chunk once this one holds CHUNK_PTS vertices. */
  piece(npts) { this.n += npts; if (this.n >= this.limit) { this.list.push(new Path2D()); this.n = 0; } }
  done() { if (this.list.length > 1 && this.n === 0) this.list.pop(); return this.list; }
}
const vertices = (piece) => (piece.type === 'LineString' ? piece.coordinates.length : piece.type === 'Polygon' ? piece.coordinates.reduce((n, r) => n + r.length, 0) : 1);
/** Set the shared projection for a view's paths: its own rotation, and its own zoom and pan unless it is a similarity view (then the un-zoomed base). */
function setProj(mv) { mv.apply(); if (similar(mv)) mv.base.proj.scale(mv.base.scale).translate(mv.base.translate); }
/** Project `obj` (d3 streams it into `p`) with the projection set by setProj. */
function project(mv, obj, p, clipped = false, chunks = null) {
  const pr = mv.base.proj, c = clipped ? clip50(mv) : null;
  setProj(mv);
  if (c) pr.clipExtent([[c[0], c[1]], [c[2], c[3]]]);
  try {
    if (!chunks) d3.geoPath(pr, p)(obj);
    else { const path = d3.geoPath(pr, chunks.ctx); for (const piece of pieces(obj)) { path(piece); chunks.piece(vertices(piece)); } }
  } finally { if (c) pr.clipExtent(null); if (similar(mv)) mv.apply(); }
}
/**
 * The Path2D of a view's `kind` and the transform it is drawn under: {path, k, tx, ty}. A view whose 50 m path is not built yet and that the
 * scene marked `interim` (it has an older frame to show meanwhile; a direct caller never is) gets its 110 m path and a background build in slices.
 */
function pathFor(mv, kind) {
  const pin = mv.pins?.get(kind); // a base layer job in progress keeps one path per kind across its steps, so a casing and its core always agree
  if (pin) return pin;
  const sh = pathFor1(mv, kind);
  mv.pins?.set(kind, sh);
  return sh;
}
function pathFor1(mv, kind) {
  kind = resolveKind(mv, kind);
  const tier = LOW_KINDS.has(kind) ? 1 : geo.tier;
  if (!LOW_KINDS.has(kind)) recent = mv;
  const key = keyOf(mv, kind, tier), x = similar(mv) ? mv.xf : IDENT;
  let p = pathCache.get(key);
  if (p) { pathCache.delete(key); pathCache.set(key, p); return { path: p, k: x.k, tx: x.tx, ty: x.ty }; }
  if (tier === 2 && mv.interim && (FALLBACK[kind] || kind === 'state')) {
    if (!failed.has(key)) queueBuild(mv, kind);
    return kind === 'state' ? { path: [], k: x.k, tx: x.tx, ty: x.ty } : pathFor(mv, FALLBACK[kind]); // state lines have no coarser file: none until built
  }
  const chunks = STROKE_KINDS.has(kind) ? new Chunks(chunkLimit(mv)) : null, obj0 = objOf(geo, kind), obj = culled(mv, obj0);
  p = chunks ? null : new Path2D();
  if (obj) project(mv, obj, p, tier === 2 || ROT_KINDS.has(kind), chunks);
  p = chunks ? chunks.done() : p;
  keep(key, p);
  return { path: p, k: x.k, tx: x.tx, ty: x.ty };
}
// Only the shapes that can be on screen are streamed through d3, which resamples and projects every point before its clip sees it (the
// Antarctic ring alone is about 30 ms of conic projection on a phone under a 4x throttle). Each piece of a geometry has a bounding cap
// (its centre and angular radius, found once). A rotating view (nh, gl) keeps the pieces whose cap reaches the visible cap of the
// projection's clip angle; Regional keeps those that reach the latitude band its clip box covers.
const D2R = Math.PI / 180;
const unitVec = (lon, lat) => { const c = Math.cos(lat * D2R); return [c * Math.cos(lon * D2R), c * Math.sin(lon * D2R), Math.sin(lat * D2R)]; };
const capsCache = new WeakMap();
function capsOf(obj) {
  let c = capsCache.get(obj);
  if (c) return c;
  c = pieces(obj).map((g) => {
    const pts = g.type === 'Polygon' ? g.coordinates[0] : g.coordinates, us = pts.map((q) => unitVec(q[0], q[1]));
    let x = 0, y = 0, z = 0;
    for (const u of us) { x += u[0]; y += u[1]; z += u[2]; }
    const n = Math.hypot(x, y, z) || 1, ctr = [x / n, y / n, z / n];
    let r = 0;
    for (const u of us) r = Math.max(r, Math.acos(Math.max(-1, Math.min(1, ctr[0] * u[0] + ctr[1] * u[1] + ctr[2] * u[2]))));
    return { g, ctr, r, lat: Math.asin(Math.max(-1, Math.min(1, ctr[2]))) / D2R, rDeg: r / D2R };
  });
  capsCache.set(obj, c);
  return c;
}
/** The latitude band [lo, hi] (degrees, 5 degrees of margin) a similarity view's clip box covers, or null. The conic's latitude falls with the distance from the pole: lowest at a corner, highest at the box's nearest point to the pole. */
function latBand(mv) {
  const c = clip50(mv), pr = mv.base.proj;
  if (!c || typeof pr.invert !== 'function') return null;
  setProj(mv);
  let lo = 90, hi = -90, ok = 0;
  try {
    const pole = pr([0, 90]), near = pole && [Math.max(c[0], Math.min(c[2], pole[0])), Math.max(c[1], Math.min(c[3], pole[1]))];
    for (const xy of [[c[0], c[1]], [c[2], c[1]], [c[0], c[3]], [c[2], c[3]], near]) {
      const ll = xy && pr.invert(xy);
      if (ll && Number.isFinite(ll[1])) { lo = Math.min(lo, ll[1]); hi = Math.max(hi, ll[1]); ok++; }
    }
  } finally { mv.apply(); }
  return ok === 5 ? [lo - 5, hi + 5] : null;
}
/** `obj` reduced to the pieces that can reach the screen in this view (obj itself when nothing can be told). */
function culled(mv, obj) {
  if (!obj) return obj;
  const pr = mv.base.proj;
  if (rotating(mv)) {
    mv.apply();
    const clip = typeof pr.clipAngle === 'function' ? pr.clipAngle() : null, rot = pr.rotate && pr.rotate();
    if (!clip || !rot) return obj;
    const c = unitVec(-rot[0], -rot[1]), lim = (clip + 2) * D2R;
    return { type: 'GeometryCollection', geometries: capsOf(obj).filter((p) => Math.acos(Math.max(-1, Math.min(1, c[0] * p.ctr[0] + c[1] * p.ctr[1] + c[2] * p.ctr[2]))) - p.r < lim).map((p) => p.g) };
  }
  if (mv.viewId === 'np') {
    const band = latBand(mv);
    if (!band) return obj;
    return { type: 'GeometryCollection', geometries: capsOf(obj).filter((p) => p.lat + p.rDeg >= band[0] && p.lat - p.rDeg <= band[1]).map((p) => p.g) };
  }
  return obj;
}
/** The sphere's outline as a path: rotation does not move it, so it is projected once per zoom and pan. */
function spherePath(mv) {
  const x = similar(mv) ? mv.xf : IDENT, key = similar(mv) ? `b${baseId(mv.base)}|sphere` : `${mv.base?.viewId ? 'b' + baseId(mv.base) : mv.key}|sphere|${mv.xf ? [mv.xf.k, mv.xf.tx, mv.xf.ty].join(',') : ''}`;
  let p = pathCache.get(key);
  if (!p) { p = new Path2D(); project(mv, { type: 'Sphere' }, p); keep(key, p); }
  return { path: p, k: x.k, tx: x.tx, ty: x.ty };
}
/** Fill or stroke a path (one Path2D, or the chunks of a stroked line mesh: `only` picks one) under its transform. Line widths are in screen px, so the stroke width is divided by the scale. */
function paint(ctx, sh, how, width, only) {
  const t = sh.k !== 1 || sh.tx || sh.ty;
  if (t) { ctx.save(); ctx.translate(sh.tx, sh.ty); ctx.scale(sh.k, sh.k); }
  const ps = Array.isArray(sh.path) ? (only === undefined ? sh.path : [sh.path[only]]) : [sh.path];
  if (how === 'stroke') { ctx.lineWidth = width / sh.k; for (const q of ps) ctx.stroke(q); } else for (const q of ps) ctx.fill(q);
  if (t) ctx.restore();
}

// ---------- the 50 m swap, projected in slices ----------
// Projecting the 50 m land, coast and borders for one view takes about 150 ms of d3 (measured 2026-11-19 in thread CPU time: one
// ~150 ms long task right after 'ready50', inside the first half second). Done in the swap's redraw, that blocked the main thread
// while the page was first painted (input, timers and frames all late). So the swap is staged: the 50 m paths of the view on
// screen are built first, a few polygons at a time in tasks of at most SLICE_MS, into the same Path2D a single call would make (d3
// streams each polygon and each line on its own, so the pieces add up to the whole); only then do the 50 m files swap in, and the
// swap's redraw finds its paths cached. A view drawn while the warm-up runs (a pan, another view) is built next, up to three views.
const SLICE_MS = 8;
const yieldTask = () => new Promise((r) => setTimeout(r, 0));
/**
 * The geometry with every point closer than `tol` degrees (plane distance in lon/lat) to the last point kept dropped, per ring or line;
 * a ring or line left with fewer than 4 (ring) or 2 points is dropped whole. The ends of every ring and line stay, so a closed ring
 * stays closed and a line keeps its ends; every point on a pole or on the antimeridian stays too. Features, collections, polygons, multi-polygons, lines and multi-lines; other types pass through.
 */
const shoelace = (r) => { let a = 0; for (let i = 0, n = r.length - 1; i < n; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a / 2; };
export function decimate(obj, tol = MID_TOL_DEG) {
  const t2 = tol * tol;
  const thin = (pts, min) => {
    if (!pts || pts.length < 2) return null;
    const out = [pts[0]]; let last = pts[0];
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i], dx = p[0] - last[0], dy = p[1] - last[1];
      // the points on the pole and on the antimeridian define how the land polygons close (the Antarctic ring runs along lat -90): all stay
      if (dx * dx + dy * dy >= t2 || Math.abs(p[1]) >= 89.9 || Math.abs(p[0]) >= 179.999) { out.push(p); last = p; }
    }
    out.push(pts[pts.length - 1]);
    if (out.length < min) return null;
    // a ring thinned to a sliver (three nearly collinear points) would be wound the wrong way round by float error, and d3 fills the rest of the sphere:
    // a ring keeps its winding and an area of at least a quarter of the tolerance's square, or it is dropped
    if (min === 4) { const a = shoelace(out); if (!(Math.abs(a) >= t2 / 4) || Math.sign(a) !== Math.sign(shoelace(pts))) return null; }
    return out;
  };
  const polygon = (cs) => { const outer = thin(cs[0], 4); return outer ? [outer, ...cs.slice(1).map((r) => thin(r, 4)).filter(Boolean)] : null; }; // a polygon whose outer ring is gone is gone
  const geom = (g) => {
    switch (g?.type) {
      case 'Polygon': { const c = polygon(g.coordinates); return c ? { ...g, coordinates: c } : null; }
      case 'MultiPolygon': { const c = g.coordinates.map(polygon).filter(Boolean); return c.length ? { ...g, coordinates: c } : null; }
      case 'LineString': { const l = thin(g.coordinates, 2); return l ? { ...g, coordinates: l } : null; }
      case 'MultiLineString': { const c = g.coordinates.map((l) => thin(l, 2)).filter(Boolean); return c.length ? { ...g, coordinates: c } : null; }
      default: return g;
    }
  };
  if (obj?.type === 'FeatureCollection') return { ...obj, features: obj.features.map((f) => decimate(f, tol)).filter(Boolean) };
  if (obj?.type === 'Feature') { const g = geom(obj.geometry); return g ? { ...obj, geometry: g } : null; }
  return geom(obj);
}

/** The geometry as a list of pieces d3 streams independently: features, then each polygon and each line. */
function pieces(obj, out = []) {
  if (!obj) return out;
  if (obj.type === 'FeatureCollection') for (const f of obj.features) pieces(f, out);
  else if (obj.type === 'Feature') pieces(obj.geometry, out);
  else if (obj.type === 'GeometryCollection') for (const g of obj.geometries) pieces(g, out);
  else if (obj.type === 'MultiPolygon') for (const c of obj.coordinates) out.push({ type: 'Polygon', coordinates: c });
  else if (obj.type === 'MultiLineString') for (const c of obj.coordinates) out.push({ type: 'LineString', coordinates: c });
  else out.push(obj);
  return out;
}
/** The projection's state as MapView.apply sets it; restored after each slice, so code in other tasks finds it as it left it. */
const snap = (proj) => ({ r: proj.rotate ? proj.rotate() : null, s: proj.scale(), t: proj.translate() });
const restore = (proj, x) => { if (x.r && proj.rotate) proj.rotate(x.r); proj.scale(x.s).translate(x.t); };
async function slicedPath(mv, obj, chunked = false) {
  const parts = pieces(culled(mv, obj)), chunks = chunked ? new Chunks(chunkLimit(mv)) : null, p = chunked ? null : new Path2D(), proj = mv.base.proj;
  for (let i = 0; i < parts.length;) {
    const t0 = performance.now(), was = snap(proj);
    const c = clip50(mv);
    setProj(mv);
    if (c) proj.clipExtent([[c[0], c[1]], [c[2], c[3]]]);
    const path = d3.geoPath(proj, chunks ? chunks.ctx : p);
    try { do { path(parts[i]); if (chunks) chunks.piece(vertices(parts[i])); i++; } while (i < parts.length && performance.now() - t0 < SLICE_MS); } finally { if (c) proj.clipExtent(null); restore(proj, was); }
    if (i < parts.length) await yieldTask();
  }
  return chunks ? chunks.done() : p;
}
/** Builds the 50 m paths of the view on screen (and of any view drawn meanwhile) before the swap. */
async function warm(next) {
  for (let n = 0; n < 3; n++) {
    const mv = recent;
    if (!mv) return;
    const low = pxPerDeg(mv) < LOW_PX_PER_DEG; // a view under LOW_PX_PER_DEG draws the thinned 50 m geometry
    for (const kind of ['land', 'coast', 'border', ...(mv.viewId === 'np' && next.states ? ['state'] : [])]) {
      const k = low && MID[kind] && objOf(next, MID[kind]) ? MID[kind] : kind, key = keyOf(mv, k, 2);
      if (!pathCache.has(key)) keep(key, await slicedPath(mv, objOf(next, k), STROKE_KINDS.has(k)));
    }
    note('warm50');
    if (recent.key === mv.key) return;
  }
}

// A view's 50 m paths, built in the background in slices: the newest view first, one path at a time, all of a view's kinds together. When
// the last of a view's paths has landed, or failed, the rev moves on (the base layers' cache key includes it) and `onPathsReady` fires.
const queue = new Map(); // key -> {mv, kind}
const failed = new Set(); // keys of paths that could not be built: the view keeps their 110 m stand-in and does not ask again
let draining = false;
function queueBuild(mv, kind) {
  if (queue.has(keyOf(mv, kind, 2))) return;
  for (const k0 of ['land', 'coast', 'border', ...(mv.viewId === 'np' && geo.states ? ['state'] : [])]) {
    const k = resolveKind(mv, k0), key = keyOf(mv, k, 2);
    if (!pathCache.has(key) && !queue.has(key) && !failed.has(key)) queue.set(key, { mv, kind: k });
  }
  while (queue.size > 12) queue.delete(queue.keys().next().value);
  if (!draining) { draining = true; Promise.resolve().then(drain); }
}
async function drain() {
  try {
    while (queue.size) {
      const [key, { mv, kind }] = [...queue.entries()].pop();
      queue.delete(key);
      if (!geo || geo.tier !== 2) continue;
      if (!pathCache.has(key)) {
        try { keep(key, await slicedPath(mv, objOf(geo, kind), STROKE_KINDS.has(kind))); } catch (e) { console.warn('basemap 50 m path failed', e.message); if (failed.size > 48) failed.clear(); failed.add(key); }
      }
      if ([...queue.values()].some((e) => pathsId(e.mv) === pathsId(mv))) continue; // the view's other paths are still coming
      rev++;
      for (const fn of [...readyFns]) { try { fn(); } catch (e) { console.warn(e.message); } }
    }
  } finally { draining = false; }
}

/** The chart ground a legacy theme token set stands for: light themes draw on Paper, dark on Night. */
export function groundOf(th) {
  if (th && th.ground) return th.ground;
  const hex = String(th?.ocean || '#000').replace('#', '');
  return parseInt(hex.slice(0, 2), 16) > 0x80 ? 'paper' : 'night';
}

const GRATICULE = d3.geoGraticule().step([30, 30])();

/**
 * Ocean, graticule, land fill, as a list of steps (each a function that draws one part): `drawFills` runs them at once; the base layer
 * job of compose.js runs a few a frame and flushes between them, so no frame carries the whole layer. ctx is in CSS px (already scaled
 * for dpr). `low` uses the 110 m coastline. With `ground` given, ocean and land come from chartTokens(ground); without it they come from
 * `th` (the legacy theme).
 */
export function fillSteps(ctx, mv, th, low = false, ground = undefined) {
  const { W, H } = mv, tk = chartTokens(ground || groundOf(th));
  const ocean = ground ? tk.ocean : th.ocean, land = ground ? tk.land : th.land;
  let sph = null;
  return [
    () => {
      mv.apply();
      ctx.fillStyle = ocean;
      ctx.fillRect(0, 0, W, H);
      sph = mv.viewId !== 'np' ? spherePath(mv) : null; // the outline of the sphere: a circle or the Equal Earth edge, the same whatever the rotation
      if (sph) { ctx.fillStyle = ocean; paint(ctx, sph, 'fill'); }
    },
    () => {
      if (!geo) return;
      if (geo.tier === 1) note('firstDraw110');
      ctx.fillStyle = land; paint(ctx, pathFor(mv, low ? 'landRot' : 'land'), 'fill');
    },
    () => {
      mv.apply();
      ctx.beginPath(); d3.geoPath(mv.base.proj, ctx)(GRATICULE);
      ctx.strokeStyle = tk.graticule.color; ctx.globalAlpha = tk.graticule.alpha; ctx.lineWidth = tk.graticule.width; ctx.stroke(); ctx.globalAlpha = 1;
      if (sph) { ctx.strokeStyle = th.hairline; paint(ctx, sph, 'stroke', 1); }
    },
  ];
}
export function drawFills(ctx, mv, th, low = false, ground = undefined) { for (const f of fillSteps(ctx, mv, th, low, ground)) f(); }

/**
 * Coastlines, borders and (Regional) US state lines on a transparent canvas: each a core over a casing in the
 * contrasting colour, so a line stays legible over any band of the field (REF-5, REF-34). `ground` defaults to the one
 * `th` stands for. A list of steps, like `fillSteps`.
 */
export function lineSteps(ctx, mv, th, low = false, ground = undefined) {
  if (!geo) return [];
  const tk = chartTokens(ground || groundOf(th));
  const stroke = (kind, color, alpha, width) => {
    let sh = null, i = 0; // one chunk of the line mesh a call (see MORE)
    return () => {
      if (kind === 'state' && !(mv.viewId === 'np' && geo.states)) return undefined;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      sh ||= pathFor(mv, kind);
      if (Array.isArray(sh.path) && !sh.path.length) return undefined;
      ctx.globalAlpha = alpha; ctx.strokeStyle = color; paint(ctx, sh, 'stroke', width, Array.isArray(sh.path) ? i : undefined);
      ctx.globalAlpha = 1;
      return Array.isArray(sh.path) && ++i < sh.path.length ? MORE : undefined;
    };
  };
  if (low) return [stroke('coastRot', tk.coast.color, tk.coast.alpha, tk.coast.width)]; // rotating: the 110 m coastline core only
  return [
    stroke('border', tk.border.casing, tk.border.casingAlpha, tk.border.casingWidth),
    stroke('coast', tk.coast.casing, tk.coast.casingAlpha, tk.coast.casingWidth),
    stroke('state', tk.stateLine.color, tk.stateLine.alpha, tk.stateLine.width),
    stroke('border', tk.border.color, tk.border.alpha, tk.border.width),
    stroke('coast', tk.coast.color, tk.coast.alpha, tk.coast.width),
  ];
}
export function drawLines(ctx, mv, th, low = false, ground = undefined) { for (const f of lineSteps(ctx, mv, th, low, ground)) while (f() === MORE); }
