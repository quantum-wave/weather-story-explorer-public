// C2-01: "brief me on any place". buildScript accepts input.only (a BriefPlace): the script is title, picture (the hook when the place has a
// headline day), the place in the home chapter's two-beat form, a trip beat when the place is a trip, sure, end. Every honesty rule of
// C1-01 (H1-H8) is re-asserted here on these scripts. Injected inputs carry the caps; the fixtures (synthetic-15d raw and live-like) prove
// gatherInput with a real focus on a trip, a person, a pinned place and a searched city.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const site = new URL('../../../site/js/', import.meta.url);
const load = (p) => import(new URL(p, site).href);
const S = await load('story/index.js');
const P = await load('story/phrases.js');
const CF = await load('story/confidence.js');
const data = await load('data/index.js');
const gz = await load('pins/gazetteer.js');
const { store } = await load('state.js');
const { createPins } = await load('pins/index.js');
const B = await load('brief/script.js');
const C = await load('brief/copy.js');
const K = await load('brief/contract.js');
const fixtures = new URL('../fixtures/', import.meta.url).pathname;
gz.setData(JSON.parse(fs.readFileSync(new URL('../geo/cities.json', site), 'utf8')));

const HOUR = 3600e3, DAY = 24 * HOUR;
const shim = (dir, patch) => async (url) => {
  const f = path.join(dir, url.replace(/^data\//, ''));
  if (!fs.existsSync(f)) return { ok: false, status: 404 };
  const buf = fs.readFileSync(f);
  if (patch && url.endsWith('manifest.json')) { const m = patch(JSON.parse(buf.toString())); return { ok: true, status: 200, json: async () => m }; }
  return { ok: true, status: 200, json: async () => JSON.parse(buf.toString()), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
};
const liveLike = (run) => (m) => { m.sample = false; delete m.cases; delete m.sample_note; for (const f of Object.values(m.fields)) delete f.case; m.run = run; m.generated = run.replace('00:00Z', '09:30Z'); return m; };
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; };
const NOW = Date.parse('2026-11-17T14:00:00Z');

/** gatherInput on a fixture with store.focus set the way a card tap sets it (pins.focusOf) or from a given focus. */
async function gather(name, { patch = null, focus = null, trip = 'Trip to Denver Nov 25 to Nov 28', people = true, friend = false } = {}) {
  data._reset({ fetch: shim(path.join(fixtures, name), patch) });
  store.set({ case: 'A', focus: null });
  const manifest = await data.loadManifest();
  const pins = createPins({ storage: mem(), today: () => '2026-11-17' });
  if (people) for (const q of ['Maya in Portland', 'Sam in Boston']) await pins.quickAdd(q);
  if (trip) await pins.quickAdd(trip);
  const f = typeof focus === 'function' ? focus(pins) : focus;
  store.set({ focus: f });
  const app = { data, story: S, pins, store, manifest, now: () => NOW, friend: { active: () => friend } };
  const input = await B.gatherInput(app);
  input.zone = 'UTC';
  return { input, app, pins };
}
const byName = (n) => (pins) => pins.focusOf(pins.all().find((p) => p.name === n).id);
const tripFocus = (pins) => pins.focusOf(pins.trips()[0].id);

const G = {
  trip: await gather('synthetic-15d', { patch: liveLike('2026-11-17T00:00Z'), focus: tripFocus }),
  tripRaw: await gather('synthetic-15d', { focus: tripFocus }),
  person: await gather('synthetic-15d', { patch: liveLike('2026-11-17T00:00Z'), focus: byName('Maya') }),
  personRaw: await gather('synthetic-15d', { focus: byName('Maya') }),
  searched: await gather('synthetic-15d', { patch: liveLike('2026-11-17T00:00Z'), focus: { lat: 48.86, lon: 2.35, label: 'Paris', kind: 'place', placeRef: 'c2988507' }, people: false, trip: null }),
  home: await gather('synthetic-15d', { patch: liveLike('2026-11-17T00:00Z'), focus: null }),
  nomean: await gather('synthetic-15d-nomean', { patch: liveLike('2026-11-17T00:00Z'), focus: byName('Sam') }),
  small: await gather('synthetic', { patch: liveLike('2026-11-17T00:00Z'), focus: byName('Maya') }),
};

// ---------- injected inputs (the C1-01 helpers) ----------

const ORIGIN = Date.parse('2026-11-17T00:00:00Z');
const STEPS = Array.from({ length: 61 }, (_, i) => 6 * i);
const per6 = (perDay, steps = STEPS) => ({ steps: steps.slice(), values: Float32Array.from(steps, (s) => perDay[Math.min(14, Math.floor(s / 24))] ?? 0) });
const rain6 = (perDay) => { const steps = STEPS.filter((s) => s > 0); return { steps, values: Float32Array.from(steps, (s) => (perDay[Math.min(14, Math.floor((s - 0.001) / 24))] ?? 0) / 4) }; };
const manifestOf = ({ live = true, spread = true, mean = true } = {}) => ({
  schema: 1, sample: !live, model: 'ECMWF', run: '2026-11-17T00:00Z', generated: '2026-11-17T09:30Z',
  fields: { z500a: { steps: STEPS }, ...(spread ? { z500sd: { steps: STEPS } } : {}), ...(mean ? { z500em: { steps: STEPS.filter((s) => s >= 144) } } : {}), tp6: { steps: STEPS.filter((s) => s > 0) }, msl: { steps: STEPS } },
});
const flat = (v) => Array(15).fill(v);
function daysOf({ z = flat(0), sd = flat(20), wet = flat(0), spread = true, nowH = 2, manifest }) {
  const series = { windows: [], z500a: per6(z), z500sd: spread ? per6(sd) : null, tp6: rain6(wet), t850a: null, t2m: null, pr1: null, pr10: null, ws250max: null };
  return S.daysFromSeries(series, { originMs: ORIGIN, fromMs: ORIGIN, toMs: ORIGIN + 14 * DAY, anchorMs: ORIGIN, offsetMin: 0, nowMs: ORIGIN + nowH * HOUR, manifest });
}
const sampleOf = ({ z = flat(0), sd = flat(20), spread = true }) => ({ steps: STEPS.slice(), anomDam: per6(z).values.map((v) => v / 10), spreadDam: spread ? Array.from(per6(sd).values, (v) => v / 10) : null });
const HOME = { key: 'home', kind: 'home', name: 'San Francisco', city: 'San Francisco', lat: 37.77, lon: -122.42 };
const DEN = { key: 'trip:t', kind: 'trip', label: 'Denver', name: 'Denver', city: 'Denver', lat: 39.74, lon: -104.98, start: '2026-11-25', end: '2026-11-28' };
const MAYA = { key: 'pin:m', kind: 'person', name: 'Maya', city: 'Portland', lat: 45.52, lon: -122.68 };
const TROUGH = [0, 0, -80, -80, -80, -80, -80, ...flat(0).slice(7)];

/** An input whose only place has the given series; home's own series are different, so a script that read home's would show it. */
function inject({ only = MAYA, live = true, spread = true, mean = true, nowH = 2, trips = [], lensOk = () => true, homeSeries = { z: flat(60), wet: flat(8) }, ...series } = {}) {
  const manifest = manifestOf({ live, spread, mean });
  const o = { ...series, spread, nowH, manifest };
  return {
    manifest, dataLabel: live ? 'ECMWF run Tue 17 Nov, 12 am UTC' : 'Recorded · 17 Nov · not live', live, nowMs: ORIGIN + nowH * HOUR, nowH, hasMean: mean, zone: 'UTC',
    home: HOME, only, trips, pins: [], friendPlace: null, lensOk, notabilityOf: () => ({ score: 0, reason: '' }),
    days: { home: daysOf({ ...homeSeries, spread, nowH, manifest }), [only.key]: daysOf(o) }, sample: { home: sampleOf({ ...homeSeries, spread }), [only.key]: sampleOf(o) },
  };
}
const beatOf = (s, id) => s.beats.find((b) => b.id === id);
const chapters = (s) => s.beats.map((b) => b.chapter);
const camBeats = (s) => s.beats.filter((b) => b.camera);
const subset = (days, from, to) => Object.assign(days.filter((c) => c.lead >= from && c.lead <= to), { coverage: days.coverage });
const RAINISH = /rain likely|rain possible|heavy rain|light rain|\bdry\b|°/i;

// ---------- the shape ----------

test('only: a place with a headline day is title, picture hook x3, home x2, sure, end; the place is the briefed place, not home', () => {
  const s = B.buildScript(inject({ z: TROUGH }));
  assert.deepEqual(s.beats.map((b) => b.id), ['title', 'picture-hold', 'picture-rewind', 'picture-forward', 'home-near', 'home-later', 'sure', 'end']);
  assert.deepEqual(s.beats.filter((b) => b.chapter === 'picture').map((b) => b.hook), ['hold', 'rewind', 'forward']);
  for (const b of s.beats.filter((x) => ['picture', 'home'].includes(x.chapter))) { assert.equal(b.place.key, 'pin:m'); assert.equal(b.place.kind, 'person'); }
  const hold = beatOf(s, 'picture-hold');
  assert.equal(hold.camera.lat, MAYA.lat); assert.equal(hold.camera.lon, MAYA.lon); assert.equal(hold.t0, 36); assert.equal(beatOf(s, 'picture-rewind').t1, 2);
  assert.match(s.beats[0].title, /Maya/); assert.match(s.beats[0].title, /Portland/);
  const near = beatOf(s, 'home-near'), days = daysFor(inject({ z: TROUGH }), 'pin:m');
  assert.deepEqual(near.lines, [S.summarize(subset(days, 1, 3), { sample: false })]);
  assert.doesNotMatch(JSON.stringify(s), /San Francisco/, 'nothing of home is in a briefing of another place');
});
const daysFor = (input, key) => input.days[key];

test('only: no headline day gives one picture beat with the teaching line for the place; a place with no rain has no rain beat even when it is wet', () => {
  const s = B.buildScript(inject({ z: flat(0), wet: [0, 0, 10, ...flat(0).slice(3)] }));
  assert.deepEqual(chapters(s), ['title', 'picture', 'home', 'home', 'sure', 'end'], 'the home chapter is two beats: no rain beat in a place briefing');
  assert.equal(beatOf(s, 'picture').lines[0], C.teaching('Portland'));
});

test('only: a trip place adds the trip beat after the home chapter and before sure; a person or a place does not', () => {
  const s = B.buildScript(inject({ only: DEN, z: TROUGH, trips: [{ ...DEN, start: '2026-11-21', end: '2026-11-24' }] }));
  assert.deepEqual(chapters(s), ['title', 'picture', 'picture', 'picture', 'home', 'home', 'trip', 'sure', 'end']);
  const t = beatOf(s, 'trip');
  assert.equal(t.place.key, 'trip:t'); assert.equal(t.title, 'Denver'); assert.ok(t.t1 <= K.DETAIL_END_H);
  assert.equal(B.buildScript(inject({ z: TROUGH })).beats.some((b) => b.chapter === 'trip'), false);
  // another trip in the input is never this place's trip
  const other = B.buildScript(inject({ only: MAYA, z: TROUGH, trips: [{ ...DEN }], extra: {} }));
  assert.equal(other.beats.some((b) => b.chapter === 'trip'), false);
});

test('only: no people beats, no Add invitation, no "more in People"; a friend link wins over only', () => {
  const inp = inject({ z: TROUGH });
  inp.pins = [{ key: 'pin:z', kind: 'person', name: 'Zed', city: 'Rome', lat: 41.9, lon: 12.5 }];
  inp.notabilityOf = () => ({ score: 9, reason: '' });
  inp.days['pin:z'] = daysOf({ wet: flat(9), nowH: 2, manifest: inp.manifest });
  const s = B.buildScript(inp);
  assert.equal(s.beats.some((b) => b.chapter === 'people'), false);
  assert.equal(s.morePeople, 0);
  assert.equal(s.beats.at(-1).lines.includes(C.END_ADD), false);
  assert.equal(s.beats.at(-1).lines.some((l) => /People/.test(l)), false);
  const f = B.buildScript({ ...inp, friendPlace: { key: 'shared', kind: 'shared', name: 'Paris', city: 'Paris', lat: 48.86, lon: 2.35 }, days: { ...inp.days, shared: daysOf({ nowH: 2, manifest: inp.manifest }) }, sample: { ...inp.sample, shared: sampleOf({}) } });
  assert.ok(f.beats.filter((b) => b.chapter === 'home').every((b) => b.place.kind === 'shared'));
});

test('only: pure and synchronous, and the same input gives a deep-equal Script; the input is not changed', () => {
  const input = inject({ z: TROUGH });
  const before = JSON.stringify([input.sample, input.only, input.nowH]);
  const a = B.buildScript(input), b = B.buildScript(input);
  assert.ok(!(a instanceof Promise)); assert.deepEqual(a, b);
  assert.equal(JSON.stringify([input.sample, input.only, input.nowH]), before);
  for (const [k, g] of Object.entries(G)) assert.deepEqual(B.buildScript(g.input), B.buildScript(g.input), k);
});

// ---------- a trip wholly in days 8-15 ----------

test('a trip wholly in days 8-15: no day-level line, no near or later beat, zoom 1 on every camera beat, and the script still plays', () => {
  for (const live of [true, false]) {
    const input = inject({ only: DEN, live, z: TROUGH, wet: [0, 0, 10, 10, 10, 10, 10, ...flat(0).slice(7)], trips: [DEN] }); // Nov 25 is day 9
    const s = B.buildScript(input);
    assert.deepEqual(chapters(s), ['title', 'picture', 'trip', 'sure', 'end'], `live ${live}`);
    const dl = new Set([P.reasonPhrase(input.days['trip:t']), ...Object.values(P.PATTERN_LINE).map((x) => `${x}.`), S.summarize(subset(input.days['trip:t'], 1, 3), { sample: !live }), S.summarize(subset(input.days['trip:t'], 4, 7), { sample: !live })]);
    dl.delete('');
    for (const b of s.beats) {
      for (const l of b.lines) { assert.ok(!dl.has(l), `${b.id}: ${l}`); assert.doesNotMatch(l, RAINISH, `${b.id}: ${l}`); }
      assert.ok(b.camera === null || b.camera.zoom === 1, `${b.id} zoom ${b.camera?.zoom}`);
    }
    const t = beatOf(s, 'trip');
    assert.match(t.lines[0], live ? /^Too early for details/ : /^Beyond this (sample|recording)/); assert.equal(t.camera.zoom, 1); assert.ok(t.t0 > K.DETAIL_END_H);
    assert.equal(beatOf(s, 'picture').hook, undefined);
    assert.ok(s.totalMs >= 15000 && s.totalMs <= 45000, String(s.totalMs));
  }
});

test('a trip wholly in days 8-15 on the fixtures (synthetic-15d raw and live-like): the same, from gatherInput', async () => {
  const far = (nm) => (pins) => pins.focusOf(pins.trips()[0].id);
  for (const patch of [null, liveLike('2026-11-17T00:00Z')]) {
    const g = await gather('synthetic-15d', { patch, focus: far(), trip: 'Trip to Denver Nov 26 to Nov 28', people: false });
    assert.equal(g.input.only.kind, 'trip');
    const s = B.buildScript(g.input);
    assert.deepEqual(chapters(s), ['title', 'picture', 'trip', 'sure', 'end']);
    for (const b of s.beats) { assert.ok(b.camera === null || b.camera.zoom === 1, b.id); if (b.t0 > 168 || b.t1 > 168) for (const l of b.lines) assert.doesNotMatch(l, RAINISH, b.id); }
    assert.match(beatOf(s, 'trip').lines[0], patch ? /^Too early for details/ : /^Beyond this sample/);
  }
});

// ---------- the honesty rules, unchanged, on place scripts ----------

const SCRIPTS = () => {
  const inj = [inject({ z: TROUGH }), inject({ z: flat(0) }), inject({ spread: false }), inject({ sd: flat(40), z: flat(-100) }), inject({ live: false, z: TROUGH }), inject({ mean: false, z: TROUGH }),
    inject({ only: DEN, z: TROUGH, trips: [{ ...DEN, start: '2026-11-21', end: '2026-11-24' }] }), inject({ only: DEN, trips: [DEN] }), inject({ lensOk: (c) => c !== 's' && c !== 'c', z: TROUGH })];
  const sd = flat(20); sd[4] = 50; const z = flat(0); z[4] = 20;
  inj.push(inject({ z, sd }));
  return [...inj, ...Object.values(G).map((g) => g.input)].filter((i) => i.only).map((i) => [i, B.buildScript(i)]);
};

test('H1 every camera is within ZOOM_CAP of its level; 1 past 168, with no clear signal or at pattern-only; at most LEAD_ONLY_CAP without spread', () => {
  let n = 0; const caps = new Set();
  for (const [, s] of SCRIPTS()) for (const b of camBeats(s)) {
    n++; caps.add(b.camera.zoom);
    assert.ok(b.camera.zoom <= K.ZOOM_CAP[b.sure.level], `${b.id} zoom ${b.camera.zoom} level ${b.sure.level}`);
    if (b.t0 > 168 || b.t1 > 168 || b.sure.signal === 'none' || ['pattern-only', 'none'].includes(b.sure.level)) assert.equal(b.camera.zoom, 1, b.id);
    if (b.sure.source === 'lead') assert.ok(b.camera.zoom <= K.LEAD_ONLY_CAP, b.id);
  }
  assert.ok(n >= 15, `${n} camera beats`); assert.ok(caps.size >= 3, `distinct zooms: ${[...caps]}`);
});

test('H1 signal none at lead 5 and a 7 dam spread at lead 4 hold the beat that covers them at 1 and 1.4', () => {
  const sd = flat(20); sd[4] = 50; const z = flat(0); z[4] = 20;
  const near = B.buildScript(inject({ z, sd })).beats.filter((b) => b.chapter === 'home');
  const later = near.find((b) => b.id === 'home-later');
  assert.equal(later.sure.signal, 'none'); assert.equal(later.camera.zoom, 1);
  const sd2 = flat(20); sd2[3] = 70;
  const l2 = beatOf(B.buildScript(inject({ z: flat(-100), sd: sd2 })), 'home-later');
  assert.equal(l2.sure.level, 'low'); assert.equal(l2.camera.zoom, 1.4);
});

test('H2 every beat between title and end has a stamp with its days, zone and caption; the phrase is words only on live data', () => {
  for (const [i, s] of SCRIPTS()) for (const b of s.beats) {
    if (b.chapter === 'title' || b.chapter === 'end') { assert.equal(b.sure, null); continue; }
    assert.ok(b.sure && b.sure.caption && b.sure.zone && b.sure.days.length === 2, `${b.id}`);
    if (!i.live) assert.equal(b.sure.phrase, '', b.id);
  }
});

test('H3 a beat with a day-level line plays inside the first step to 168; a beat past 168 carries none of the rain, dry or degree words', () => {
  let withLine = 0, past = 0;
  for (const [i, s] of SCRIPTS()) {
    const key = i.only.key, d = i.days[key];
    const dl = new Set([P.reasonPhrase(d), S.summarize(subset(d, 1, 3), { sample: !i.live }), S.summarize(subset(d, 4, 7), { sample: !i.live }), ...Object.values(P.PATTERN_LINE).map((x) => `${x}.`)]); dl.delete('');
    for (const b of s.beats) {
      if (b.lines.some((l) => dl.has(l))) { withLine++; assert.ok(b.t0 <= 168 && b.t1 <= 168, `${b.id} ${b.t0}-${b.t1}`); }
      if (b.t0 > 168 || b.t1 > 168) { past++; for (const l of b.lines) assert.doesNotMatch(l, RAINISH, `${b.id}: ${l}`); }
    }
  }
  assert.ok(withLine >= 10 && past >= 4, `${withLine} / ${past}`);
});

test('H4 with z500sd and lens c the beat before end is the confidence chapter over the whole run; without, a held beat that says so', () => {
  for (const [i, s] of SCRIPTS()) {
    const b = s.beats.at(-2), st = i.manifest.fields.z500a.steps;
    assert.equal(b.chapter, 'sure'); assert.equal(s.beats.at(-1).chapter, 'end');
    if (i.manifest.fields.z500sd && i.lensOk('c')) {
      assert.equal(b.lens, 'c'); assert.equal(b.t0, st[0]); assert.equal(b.t1, st.at(-1)); assert.equal(b.camera, null);
      assert.deepEqual(b.zoneCaptions.map((z) => z.caption), CF.zones(st.at(-1), { hasMean: i.hasMean }).map((z) => z.caption));
    } else assert.equal(b.t0, b.t1);
  }
  const noSd = B.buildScript(inject({ spread: false })).beats.at(-2);
  assert.equal(noSd.lines[0], C.NO_SPREAD_LINE); assert.equal(noSd.lens, 'z');
});

test('H6 and the data label: every beat of a recorded place briefing carries the label; on live data only the title names the run', () => {
  const rec = B.buildScript(inject({ live: false, z: TROUGH }));
  for (const b of rec.beats) assert.equal(b.label, 'Recorded · 17 Nov · not live', b.id);
  assert.equal(rec.sample, true);
  for (const b of B.buildScript(inject({ z: TROUGH })).beats.filter((x) => x.chapter !== 'title')) assert.equal(b.label, '');
});

test('H7 every line is the briefing’s own copy or byte-equal to a phrases or confidence output; no new weather words', () => {
  const own = new Set([C.teaching('Portland'), C.teaching('Denver'), C.REWIND_LIVE, C.REWIND_FIXED, C.SURE_LINE, C.NO_SPREAD_LINE, C.NO_MAP_LINE]);
  for (const [i, s] of SCRIPTS()) {
    const d = i.days[i.only.key];
    const known = new Set([P.reasonPhrase(d), S.summarize(subset(d, 1, 3), { sample: !i.live }), S.summarize(subset(d, 4, 7), { sample: !i.live }), ...Object.values(P.PATTERN_LINE).map((x) => `${x}.`), ...own]);
    for (const t of i.trips || []) known.add(P.tripLine(t, d, { ...d.coverage, todayDate: d.coverage.todayDate || d.coverage.firstDate }, { now: i.nowMs, sample: !i.live }));
    for (const b of s.beats) for (const l of b.lines) {
      const ok = known.has(l) || /^Next update usually about /.test(l) || l === C.teaching(i.only.city);
      assert.ok(ok, `${b.id}: ${l}`);
      assert.doesNotMatch(l, /\b(settled|unsettled|will|definitely|guaranteed|arrives|reaches|hits)\b/i, l);
    }
  }
});

test('every beat: at most 2 lines of 110 characters, ms 1200-14000, t0 and t1 inside the run; totalMs 15 to 45 seconds', () => {
  const totals = [];
  for (const [i, s] of SCRIPTS()) {
    const st = i.manifest.fields.z500a.steps, lo = st[0], hi = st.at(-1);
    for (const b of s.beats) {
      assert.ok(b.lines.length <= 2); for (const l of b.lines) assert.ok(l.length <= 110, l);
      assert.ok(b.ms >= 1200 && b.ms <= 14000, `${b.id} ${b.ms}`); assert.ok(b.t0 >= lo && b.t0 <= hi && b.t1 >= lo && b.t1 <= hi, `${b.id} ${b.t0}-${b.t1}`);
    }
    totals.push(s.totalMs);
    assert.ok(s.totalMs >= 15000 && s.totalMs <= 45000, `${s.totalMs} ${chapters(s)}`);
  }
  assert.ok(Math.max(...totals) > 30000 && Math.min(...totals) < 30000, `range ${Math.min(...totals)}-${Math.max(...totals)}`);
});

test('a lens whose field is absent is never scheduled: a place briefing has no lens s beat in any case, and none for lens c when unavailable', () => {
  for (const [, s] of SCRIPTS()) assert.equal(s.beats.some((b) => b.lens === 's'), false);
  assert.equal(B.buildScript(inject({ lensOk: (c) => c !== 'c' })).beats.at(-2).lens, 'z');
});

test('a place outside np05 gets view gl, never np', () => {
  const lisbon = { key: 'pin:l', kind: 'person', name: 'Lee', city: 'Lisbon', lat: 38.72, lon: -9.14 };
  const s = B.buildScript(inject({ only: lisbon, z: TROUGH }));
  for (const b of camBeats(s)) assert.equal(b.view, 'gl', b.id);
  for (const b of B.buildScript(inject({ z: TROUGH })).beats.filter((x) => x.camera)) assert.equal(b.view, 'np', b.id);
});

// ---------- gatherInput: the focus becomes the only place ----------

test('gatherInput: a focus on a trip, a person, a pinned place or a searched city becomes input.only; home and no focus do not', () => {
  assert.equal(G.trip.input.only.kind, 'trip'); assert.equal(G.trip.input.only.name, 'Denver'); assert.equal(G.trip.input.only.start, '2026-11-25');
  assert.equal(G.trip.input.trips.length, 1); assert.equal(G.trip.input.trips[0].key, G.trip.input.only.key);
  assert.equal(G.person.input.only.kind, 'person'); assert.equal(G.person.input.only.name, 'Maya'); assert.equal(G.person.input.only.city, 'Portland');
  assert.equal(G.searched.input.only.kind, 'place'); assert.equal(G.searched.input.only.city, 'Paris');
  assert.equal(G.home.input.only ?? null, null);
  for (const g of [G.trip, G.person, G.searched, G.nomean]) { const k = g.input.only.key; assert.ok(g.input.days[k].length >= 7, k); assert.ok(g.input.sample[k].steps.length > 0, k); assert.equal(g.input.pins.length, 0, 'a place briefing reads no other pins'); }
});

test('gatherInput: a focus on home, on the home city by search, or on nothing leaves the briefing as it was', async () => {
  const h = await gather('synthetic-15d', { patch: liveLike('2026-11-17T00:00Z'), focus: (pins) => pins.focusOf('home') });
  assert.equal(h.input.only ?? null, null); assert.ok(h.input.pins.length >= 1);
  const sf = await gather('synthetic-15d', { patch: liveLike('2026-11-17T00:00Z'), focus: (pins) => ({ lat: pins.home().lat, lon: pins.home().lon, label: pins.home().name, kind: 'place', placeRef: null }) });
  assert.equal(sf.input.only ?? null, null);
  store.set({ focus: null });
  assert.equal(B.focusPlace(h.app), null);
  store.set({ focus: h.pins.focusOf(h.pins.all().find((p) => p.name === 'Sam').id) });
  assert.equal(B.focusPlace(h.app).name, 'Sam');
  store.set({ focus: h.pins.focusOf(h.pins.trips()[0].id) });
  assert.equal(B.focusPlace(h.app).kind, 'trip');
});

test('focusPlace: two people in one city and two trips to one city resolve to the card that was focused, from the home UI focus key', async () => {
  const g = await gather('synthetic-15d', { patch: liveLike('2026-11-17T00:00Z'), focus: null, people: false, trip: null });
  for (const q of ['Maya in Portland', 'Sam in Portland', 'Trip to Denver Nov 19 to Nov 20', 'Trip to Denver Nov 25 to Nov 28']) await g.pins.quickAdd(q);
  const sam = g.pins.all().find((p) => p.name === 'Sam'), maya = g.pins.all().find((p) => p.name === 'Maya');
  const trips = g.pins.trips().slice().sort((a, b) => (a.start < b.start ? -1 : 1));
  assert.equal(trips.length, 2);
  const at = (key, focus) => { store.set({ focus }); return B.focusPlace({ ...g.app, ui: { home: { focusKey: () => key } } }); };
  assert.equal(at(`pin:${sam.id}`, g.pins.focusOf(sam.id)).name, 'Sam');
  assert.equal(at(`pin:${maya.id}`, g.pins.focusOf(maya.id)).name, 'Maya');
  assert.equal(at(`trip:${trips[1].id}`, g.pins.focusOf(trips[1].id)).start, trips[1].start);
  assert.equal(at(`trip:${trips[0].id}`, g.pins.focusOf(trips[0].id)).start, trips[0].start);
  // with no focus key the city match still answers (the old behaviour is the fallback only)
  assert.equal(at(null, g.pins.focusOf(maya.id)).kind, 'person');
});

test('a place briefing of a trip never calls it "Your next trip"; it says "This trip"', () => {
  for (const g of [G.trip, G.tripRaw]) {
    const tb = B.buildScript(g.input).beats.find((b) => b.chapter === 'trip');
    assert.ok(tb, 'a trip beat exists to check');
    assert.ok(!tb.kicker.includes(C.KICKER.trip), tb.kicker);
    assert.ok(tb.kicker.startsWith(C.KICKER.tripSolo), tb.kicker);
  }
});

test('gatherInput: a friend link keeps its own path and never becomes only', async () => {
  const g = await gather('synthetic-15d', { patch: liveLike('2026-11-17T00:00Z'), friend: true, focus: { lat: 48.86, lon: 2.35, label: 'Paris', kind: 'place', placeRef: 'c1' } });
  assert.equal(g.input.only ?? null, null); assert.equal(g.input.friendPlace.city, 'Paris');
});

test('fixtures: raw and live-like place scripts are valid; a raw one labels every beat, a live-like one shows the stamp words', () => {
  for (const [k, g] of Object.entries(G)) {
    if (!g.input.only) continue;
    const s = B.buildScript(g.input);
    assert.ok(s.totalMs >= 15000 && s.totalMs <= 45000, `${k} ${s.totalMs}`);
    assert.equal(s.beats.some((b) => b.chapter === 'people'), false, k);
    if (!g.input.live) for (const b of s.beats) assert.equal(b.label, g.input.dataLabel, `${k} ${b.id}`);
  }
  const sure = B.buildScript(G.person.input).beats.filter((b) => b.sure);
  assert.ok(sure.every((b) => b.sure.phrase !== ''));
});

test('privacy: a person’s name is in the script on the beats of that person only, never in the run, the data label or a stamp', () => {
  const s = B.buildScript(G.person.input);
  assert.ok(s.beats.some((b) => JSON.stringify(b).includes('Maya')));
  assert.doesNotMatch(JSON.stringify({ run: s.run, dataLabel: s.dataLabel }), /Maya/);
  for (const b of s.beats) assert.doesNotMatch(JSON.stringify(b.sure), /Maya/);
});

test('a place briefing is marked solo; the full briefing is not', () => {
  assert.equal(B.buildScript(inject({ z: TROUGH })).solo, true);
  const full = inject({ z: TROUGH }); delete full.only;
  assert.ok(!('solo' in B.buildScript(full)) && !('shared' in B.buildScript(full)));
});

test('a friend link’s briefing is marked shared, not solo', async () => {
  const g = await gather('synthetic-15d', { patch: liveLike('2026-11-17T00:00Z'), friend: true, focus: { lat: 48.86, lon: 2.35, label: 'Paris', kind: 'place', placeRef: 'c1' } });
  const s = B.buildScript(g.input);
  assert.equal(s.shared, true); assert.ok(!('solo' in s));
});

test('focusPlace: with no focus key the trip not yet over is picked by the viewer’s own date, not the UTC one', async () => {
  const g = await gather('synthetic-15d', { patch: liveLike('2026-11-17T00:00Z'), focus: null, people: false, trip: null });
  for (const q of ['Trip to Denver Nov 18 to Nov 19', 'Trip to Denver Nov 25 to Nov 28']) await g.pins.quickAdd(q);
  const [a, b] = g.pins.trips().slice().sort((x, y) => (x.start < y.start ? -1 : 1));
  const tz = process.env.TZ;
  try {
    process.env.TZ = 'America/Los_Angeles';
    store.set({ focus: g.pins.focusOf(a.id) });
    const at = (iso) => B.focusPlace({ ...g.app, now: () => Date.parse(iso) }).start;
    assert.equal(at('2026-11-20T03:00:00Z'), a.start, '7 pm on 19 Nov in Los Angeles: the first trip still runs');
    assert.equal(at('2026-11-20T09:00:00Z'), b.start, '1 am on 20 Nov: it is over');
  } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
});

test('gatherInput: the next trip’s days are the trip card’s own (home.tripDays); without the card, the same range is built', async () => {
  const g = await gather('synthetic-15d', { patch: liveLike('2026-11-17T00:00Z'), focus: null, people: false, trip: 'Trip to Denver Nov 19 to Nov 21' });
  const id = g.pins.trips()[0].id, own = g.input.days[`trip:${id}`], asked = [];
  assert.ok(own.length >= 3);
  const card = own.slice();
  const input = await B.gatherInput({ ...g.app, home: { tripDays: async (x) => { asked.push(x); return card; }, pinDays: async () => null } });
  assert.deepEqual(asked, [id]); assert.equal(input.days[`trip:${id}`], card);
});

test('H1 with no spread the level comes from lead time alone and no camera passes LEAD_ONLY_CAP; H2 a wet day past day 3 is at most medium', () => {
  const s = B.buildScript(inject({ spread: false, z: TROUGH }));
  for (const b of s.beats.filter((x) => x.sure)) assert.equal(b.sure.source, 'lead', b.id);
  for (const b of camBeats(s)) assert.ok(b.camera.zoom <= K.LEAD_ONLY_CAP, `${b.id} ${b.camera.zoom}`);
  const input = inject({ wet: [0, 0, 0, 0, 10, ...flat(0).slice(5)] });
  input.days['pin:m'][4].confidence = 'high';
  const later = beatOf(B.buildScript(input), 'home-later');
  assert.ok(['medium', 'low', 'pattern-only'].includes(later.sure.level), later.sure.level);
  assert.ok(later.camera.zoom <= K.ZOOM_CAP.medium);
});

test("a ready story is of the place's own day: London's midnight ends it while Los Angeles is still at 5 pm", async () => {
  const { sameLocalDay } = await import('../../../site/js/story/localday.js');
  const at = (h) => Date.UTC(2026, 10, 18, h), LONDON = -0.13, LA = -118.24;
  assert.equal(sameLocalDay(at(9), at(23), LONDON), true);
  assert.equal(sameLocalDay(at(23), at(25), LONDON), false, 'past the midnight in London');
  assert.equal(sameLocalDay(at(23), at(25), LA), true, 'the same day in Los Angeles');
  assert.equal(sameLocalDay(at(31), at(33), LA), false);
});
