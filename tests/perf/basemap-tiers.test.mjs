// W5-02: the basemap tiers the renderer draws from (Josh point 6 and the performance gate). A view under LOW_PX_PER_DEG draws the 50 m
// geometry thinned to a pixel (landMid, coastMid, borderMid), not the 110 m files, so Hawaii, the Pacific and Caribbean islands and the
// Arctic archipelago stay; long strokes are drawn a chunk a step; only the shapes that can reach the screen are projected.
// Runs on the shipped geometry and on a recording context, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const paths = [];
globalThis.Path2D = class { constructor() { this.n = 0; paths.push(this); } moveTo() { this.n++; } lineTo() { this.n++; } arc() { this.n++; } closePath() {} };
const { d3, topojson } = await import('../../site/js/vendor.js');
const bm = await import('../../site/js/render/basemap.js');

const geoDir = new URL('../../site/geo/', import.meta.url);
const read = (f) => JSON.parse(fs.readFileSync(new URL(f, geoDir), 'utf8'));
const t50 = read('land-50m.json'), c110 = read('countries-110m.json');
const land50 = topojson.feature(t50, t50.objects.land), coast50 = bm.coastMesh(t50), land110 = topojson.feature(c110, c110.objects.land);

const rings = (o, out = []) => {
  if (!o) return out;
  if (o.type === 'FeatureCollection') o.features.forEach((f) => rings(f, out));
  else if (o.type === 'Feature') rings(o.geometry, out);
  else if (o.type === 'MultiPolygon') o.coordinates.forEach((p) => out.push(p[0]));
  else if (o.type === 'Polygon') out.push(o.coordinates[0]);
  else if (o.type === 'MultiLineString') o.coordinates.forEach((l) => out.push(l));
  return out;
};
const count = (o) => rings(o).reduce((n, r) => n + r.length, 0);
const centre = (r) => [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length];
const inBox = (r, [w, s, e, n]) => { const [x, y] = centre(r); return x >= w && x <= e && y >= s && y <= n; };
const HAWAII = [-161, 18.5, -154.5, 22.5], CARIBBEAN = [-85, 10, -59, 24], FIJI = [176, -20, 181, -15];

test('decimate keeps the ends of every ring and line and drops what is smaller than the tolerance', () => {
  const ring = [[0, 0], [0.01, 0], [0.02, 0.01], [1, 0], [1, 1], [0.5, 1], [0.01, 0.9], [0, 0]];
  const out = bm.decimate({ type: 'Polygon', coordinates: [ring] }, 0.15).coordinates[0];
  assert.deepEqual(out[0], [0, 0]); assert.deepEqual(out.at(-1), [0, 0]);
  assert.ok(out.length < ring.length && out.length >= 4, `${out.length} points`);
  const speck = { type: 'Polygon', coordinates: [[[0, 0], [0.01, 0], [0.01, 0.01], [0, 0]]] };
  assert.equal(bm.decimate(speck, 0.15), null, 'a ring of three points under the tolerance is dropped whole');
  const line = bm.decimate({ type: 'MultiLineString', coordinates: [[[0, 0], [0.01, 0], [0.02, 0], [3, 3]], [[5, 5], [5.001, 5]]] }, 0.15);
  assert.deepEqual(line.coordinates[0], [[0, 0], [3, 3]], 'the points between are dropped, the ends stay');
  assert.deepEqual(line.coordinates[1], [[5, 5], [5.001, 5]], 'a line is never cut below its two ends');
});

test('the thinned 50 m land keeps the islands the 110 m land lacks, at a third to a half of the points', () => {
  const mid = bm.decimate(land50, bm.MID_TOL_DEG);
  const has = (o, box) => rings(o).filter((r) => inBox(r, box)).length;
  assert.ok(has(mid, HAWAII) >= has(land110, HAWAII) && has(mid, HAWAII) >= 5, `Hawaii: ${has(mid, HAWAII)} island rings (the 50 m land has ${has(land50, HAWAII)}, the 110 m land ${has(land110, HAWAII)})`);
  assert.ok(has(mid, CARIBBEAN) >= 4 * has(land110, CARIBBEAN), `the Caribbean: ${has(mid, CARIBBEAN)} rings against ${has(land110, CARIBBEAN)} in the 110 m land`);
  assert.ok(has(mid, FIJI) > has(land110, FIJI), `Fiji: ${has(mid, FIJI)} rings against ${has(land110, FIJI)}`);
  const total = count(mid) / count(land50);
  assert.ok(total < 0.6 && total > 0.2, `points kept: ${(total * 100).toFixed(0)}%`);
  const arctic = (o) => rings(o).filter((r) => { const [x, y] = centre(r); return y > 66 && x > -125 && x < -60; }).length;
  assert.ok(arctic(mid) > arctic(land110) * 2, `the Canadian Arctic archipelago: ${arctic(mid)} rings against ${arctic(land110)} in the 110 m land`);
});

test('no thinned ring is wound the wrong way round (d3 would fill the rest of the sphere)', () => {
  // three of the shipped 50 m islands thin to a sliver of three nearly collinear points, which float error winds backwards: d3.geoArea 4 pi
  const mid = bm.decimate(land50, bm.MID_TOL_DEG), rot = bm.decimate(land110, bm.ROT_TOL_DEG);
  const polys = (o, out = []) => { if (o.type === 'FeatureCollection') o.features.forEach((f) => polys(f, out)); else if (o.type === 'Feature') polys(o.geometry, out); else if (o.type === 'MultiPolygon') o.coordinates.forEach((c) => out.push({ type: 'Polygon', coordinates: c })); else if (o.type === 'Polygon') out.push(o); return out; };
  for (const [name, o] of [['mid', mid], ['rotating', rot]]) {
    const wrong = polys(o).filter((g) => d3.geoArea(g) > 2 * Math.PI);
    assert.equal(wrong.length, 0, `${name}: ${wrong.length} polygons cover more than half the sphere`);
  }
  assert.equal(bm.decimate({ type: 'Polygon', coordinates: [[[10.395, 42.857], [10.3, 42.8], [10.208, 42.738], [10.2, 42.7], [10.36, 42.823], [10.395, 42.857]]] }, bm.MID_TOL_DEG), null);
});

// ---- which geometry a view draws, and in chunks ----
const geoOf = (n) => { const line = (k, len) => ({ type: 'MultiLineString', coordinates: Array.from({ length: k }, (_, i) => Array.from({ length: len }, (__, j) => [-10 + i * 0.5, j * 0.001 * (i + 1)])) }); return line(n, 20); };
const land = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 0]]] } };
const fresh = (extra = {}) => bm.setBasemap({ tier: 2, land, landLow: land, landMid: land, coast: geoOf(40), coastLow: geoOf(2), coastMid: geoOf(8), coastRot: geoOf(1), borders: geoOf(40), bordersLow: geoOf(1), bordersMid: geoOf(8), borderRot: geoOf(1), states: null, ...extra });
const mkView = (viewId, key, scale) => ({ viewId, key, W: 100, H: 100, xf: { k: 1, tx: 0, ty: 0 }, base: { proj: d3.geoEquirectangular(), scale, translate: [50, 50], inset: '0,0,0,0' }, apply() { return this; } });
const strokePoints = (v, how = bm.drawLines) => {
  const calls = [];
  how({ globalAlpha: 1, lineWidth: 0, strokeStyle: '', stroke(p) { calls.push(p); }, fill() {}, save() {}, restore() {}, translate() {}, scale() {}, set lineJoin(x) {}, set lineCap(x) {} }, v, { ocean: '#000' }, false);
  return calls;
};

test('under LOW_PX_PER_DEG a view strokes the thinned 50 m geometry, over it the full 50 m, never the 110 m files', () => {
  fresh();
  const ppd = (scale) => (scale * Math.PI) / 180;
  const lowScale = (bm.LOW_PX_PER_DEG * 0.5 * 180) / Math.PI, highScale = (bm.LOW_PX_PER_DEG * 2 * 180) / Math.PI;
  assert.ok(ppd(lowScale) < bm.LOW_PX_PER_DEG && ppd(highScale) > bm.LOW_PX_PER_DEG);
  const low = strokePoints(mkView('wm', 'wm-low', lowScale)), high = strokePoints(mkView('wm', 'wm-high', highScale));
  const pts = (calls) => calls.reduce((n, p) => n + p.n, 0);
  assert.ok(pts(low) > 0 && pts(high) > 4 * pts(low), `low ${pts(low)} points, high ${pts(high)}: the low view draws the mid files (8 lines), the high one the 50 m (40 lines)`);
  fresh({ coastMid: geoOf(16), bordersMid: geoOf(16) });
  const low16 = strokePoints(mkView('wm', 'wm-low16', lowScale));
  assert.ok(pts(low16) > 1.8 * pts(low) && pts(low16) < 2.2 * pts(low), `twice the mid geometry, twice the points drawn (${pts(low)} -> ${pts(low16)}): a view under LOW_PX_PER_DEG draws the mid files`);
});

test('a long stroke is drawn a chunk a step: MORE until the last chunk, every chunk stroked once', () => {
  fresh({ coast: { type: 'MultiLineString', coordinates: Array.from({ length: 30 }, (_, i) => Array.from({ length: 400 }, (__, j) => [-10 + i * 0.5, j * 0.01])) } });
  const hi = (bm.LOW_PX_PER_DEG * 2 * 180) / Math.PI, v = mkView('wm', 'wm-chunk', hi), strokes = [];
  const ctx = { globalAlpha: 1, lineWidth: 0, strokeStyle: '', stroke(p) { strokes.push(p); }, fill() {}, save() {}, restore() {}, translate() {}, scale() {}, set lineJoin(x) {}, set lineCap(x) {} };
  const steps = bm.lineSteps(ctx, v, { ocean: '#000' }, false), coastCasing = steps[1];
  let calls = 0, more = 0;
  for (let r = coastCasing(); ; r = coastCasing()) { calls++; if (r === bm.MORE) more++; else break; if (calls > 100) assert.fail('never ends'); }
  assert.ok(calls >= 8 && calls <= 20, `12000 vertices in ${calls} chunks`);
  assert.equal(more, calls - 1); assert.equal(strokes.length, calls); assert.equal(new Set(strokes).size, calls, 'each chunk is its own Path2D');
  const biggest = Math.max(...strokes.map((p) => p.n)); assert.ok(biggest <= 1000 + 400 + 5, `the biggest chunk holds ${biggest} vertices`);
  const total = strokes.reduce((n, p) => n + p.n, 0);
  assert.ok(total >= 12000 * 0.9, `all the vertices are drawn: ${total}`);
});

const tri = (lon, lat) => ({ type: 'Polygon', coordinates: [[[lon, lat], [lon + 1, lat], [lon + 1, lat + 1], [lon, lat]]] });
const fillCtx = { fillStyle: '', globalAlpha: 1, fillRect() {}, fill() {}, stroke() {}, beginPath() {}, save() {}, restore() {}, translate() {}, scale() {}, moveTo() {}, lineTo() {}, closePath() {}, arc() {}, set lineWidth(x) {}, set strokeStyle(x) {}, set lineJoin(x) {}, set lineCap(x) {} };
/** Vertices streamed into new Path2Ds while `view` draws the land of a basemap holding `geoms`. */
function landPoints(view, geoms) {
  fresh({ landMid: { type: 'GeometryCollection', geometries: geoms }, land: { type: 'GeometryCollection', geometries: geoms } });
  const before = paths.length;
  bm.drawFills(fillCtx, view, { ocean: '#000', hairline: '#000', land: '#111' }, false);
  return paths.slice(before).reduce((n, p) => n + p.n, 0);
}
const globe = (key) => ({ viewId: 'gl', key, W: 100, H: 100, xf: { k: 1, tx: 0, ty: 0, rot: [0, 0, 0] }, base: { proj: d3.geoOrthographic().rotate([100, -40]).clipAngle(90).scale(40).translate([50, 50]), scale: 40, translate: [50, 50], inset: '' }, apply() { return this; } });
const regional = (key) => ({ viewId: 'np', key, W: 100, H: 100, xf: { k: 1, tx: 0, ty: 0 }, base: { proj: d3.geoConicConformal().parallels([30, 60]).rotate([150, 0]).center([0, 45]).scale(100).translate([50, 50]), scale: 100, translate: [50, 50], inset: '' }, clipBox: [0, 0, 100, 100], apply() { return this; } });

test('only the shapes that can be on screen are projected: the far side of a globe, the south of Regional', () => {
  const north = tri(-100, 40), farSide = tri(80, 40), antarctic = tri(-100, -75);
  const only = landPoints(globe('gl-a'), [north]), withFar = landPoints(globe('gl-b'), [north, farSide]);
  assert.ok(only > 0); assert.equal(withFar, only, 'a polygon on the far side of the globe is not streamed through d3');
  const nearAlso = landPoints(globe('gl-c'), [north, tri(-80, 30)]); assert.ok(nearAlso > only, 'a second polygon on the near side is');
  const r1 = landPoints(regional('np-a'), [north]), r2 = landPoints(regional('np-b'), [north, antarctic]);
  assert.ok(r1 > 0); assert.equal(r2, r1, 'a polygon wholly south of the latitude band of Regional is not streamed through d3');
});

test('a turn of the meridian is its own path; a pan or zoom of the same turn is not', () => {
  const v = (rot, xf = {}) => ({ ...mkView('wm', `wm-turn|${rot}|${JSON.stringify(xf)}`, 60), xf: { k: 1, tx: 0, ty: 0, rot: [rot, 0, 0], ...xf } });
  fresh();
  const first = strokePoints(v(0)), panned = strokePoints(v(0, { k: 2, tx: 5, ty: 3 })), turned = strokePoints(v(40));
  assert.ok(first.length > 0); assert.deepEqual(panned.map((p) => first.indexOf(p)), first.map((p) => first.indexOf(p)), 'the pan strokes the same Path2Ds');
  assert.equal(turned.filter((p) => first.includes(p)).length, 0, 'the turned view strokes none of them');
});

test('a view whose last path cannot be built still gets its other paths, once, and is not built again and again', async () => {
  const bad = { type: 'GeometryCollection', geometries: [{ type: 'Polygon', coordinates: null }] }, warn = console.warn;
  fresh({ land: bad, landMid: bad, landRot: land }); // the land is built last
  let fired = 0, warned = 0;
  const off = bm.onPathsReady(() => { fired++; }), r0 = bm.basemapRev(), v = Object.assign(mkView('wm', 'wm-fail', 60), { interim: true });
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 1)); };
  const draw = () => { bm.drawFills(fillCtx, v, { ocean: '#000', hairline: '#000', land: '#111' }, false); return strokePoints(v).reduce((n, p) => n + p.n, 0); };
  console.warn = () => { warned++; };
  try {
    const before = draw(); await settle();
    assert.equal(bm.basemapRev(), r0 + 1, 'the rev moved'); assert.equal(fired, 1);
    const after = draw(); await settle();
    assert.ok(after > 2 * before, `the coast and borders that were built are drawn: ${before} -> ${after} points`);
    assert.equal(warned, 1, 'the failure is reported once'); assert.equal(fired, 1, 'and no redraw loop follows');
  } finally { console.warn = warn; off(); }
});
