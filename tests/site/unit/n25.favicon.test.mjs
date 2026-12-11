// The tab icon (site/js/ui/favicon.js): the globe's pixels, and which hour counts as "today".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globePixels, currentHour, nowSampler, ICON_PX, ICON_CENTER } from '../../../site/js/ui/favicon.js';
import * as facade from '../../../site/js/data/index.js';
import { bus } from '../../../site/js/state.js';

const N = ICON_PX;
const at = (px, x, y) => Array.from(px.slice((y * N + x) * 4, (y * N + x) * 4 + 4));

test('a round globe: transparent corners, opaque centre', () => {
  const px = globePixels(N, ICON_CENTER, () => NaN);
  for (const [x, y] of [[0, 0], [N - 1, 0], [0, N - 1], [N - 1, N - 1]]) assert.equal(at(px, x, y)[3], 0);
  assert.equal(at(px, N / 2, N / 2)[3], 255);
});

test('ridges are warm, troughs are cool, and north is up', () => {
  const px = globePixels(N, ICON_CENTER, (_, lat) => (lat > ICON_CENTER[1] ? 20 : -20));
  const [nr, , nb] = at(px, N / 2, N / 4), [sr, , sb] = at(px, N / 2, (3 * N) / 4);
  assert.ok(nr > nb, 'north is orange');
  assert.ok(sb > sr, 'south is blue');
});

test('east is to the right of the facing meridian', () => {
  const px = globePixels(N, ICON_CENTER, (lon) => (lon > ICON_CENTER[0] ? 20 : -20));
  const [lr, , lb] = at(px, N / 4, N / 2), [rr, , rb] = at(px, (3 * N) / 4, N / 2);
  assert.ok(lb > lr && rr > rb);
});

test('today is an hour the run covers, within the single-run week', () => {
  const run = Date.parse('2026-01-01T00:00Z');
  const data = { fieldSteps: () => [0, 6, 360], validTime: () => new Date(run) };
  const h = (x) => run + x * 3600e3;
  assert.equal(currentHour(data, h(30)), 30);
  assert.equal(currentHour(data, h(-1)), null);
  assert.equal(currentHour(data, h(169)), null);
  assert.equal(currentHour({ ...data, fieldSteps: () => [] }, h(30)), null);
});

test('a field stored in metres is read in dam', async () => {
  const dom = { lon0: -180, lat0: 90, dlon: 90, dlat: -90, nx: 5, ny: 3 };
  const data = {
    getManifest: () => ({ domains: { g1: dom }, fields: { z500a: { units: 'gpm' } } }),
    fieldSteps: () => [0, 6], validTime: () => new Date(0), ensure: async () => {},
    storedFieldAt: () => new Float32Array(15).fill(100),
  };
  assert.equal((await nowSampler(data, 3600e3))(-130, 35), 10);
});

test('a failed quiet load announces nothing; the same chunk asked for aloud does', async () => {
  const manifest = { fields: { z500a: { steps: [0, 6], domains: ['g1'], chunks: [{ id: 'a', steps: [0, 2], files: { g1: { path: 'x.bin' } } }] } }, domains: { g1: { nx: 2, ny: 2 } } };
  facade._reset({ fetch: async (u) => (u.endsWith('manifest.json') ? { ok: true, json: async () => manifest } : { ok: false, status: 404 }) });
  await facade.loadManifest();
  let errors = 0;
  bus.on('data:error', () => errors++);
  await assert.rejects(facade.ensure('z500a', 'g1', 0, { quiet: true }));
  assert.equal(errors, 0);
  await assert.rejects(facade.ensure('z500a', 'g1', 0));
  assert.equal(errors, 1);
});
