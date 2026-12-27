// Data states a tour stop cannot reach by input: a live run of a given age, a run without its rain fields, a chunk that never
// arrives, a chunk that fails. Each helper makes a data folder under $WSE_ARTIFACTS from a committed fixture and serves it with the
// test server; the stop then opens the app on it (the stop's page may talk to that server only: page.baseUrl). The weather stays
// synthetic; the manifest says live (sample:false) the way tests/site/lib/livelike.mjs shapes it.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { startServer } from '../../site/lib/server.mjs';
import { artifactsDir } from '../../site/lib/artifacts.mjs';
import { makeLiveLike } from '../../site/lib/livelike.mjs';

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'site', 'fixtures');

/** A live-like copy of fixture `src`, its run `ageH` hours old, optionally without some fields. Returns the folder. */
export function liveDir(name, src, { ageH = 6, dropFields = [] } = {}) {
  const dir = path.join(artifactsDir(), 'visual-live', name);
  makeLiveLike(dir, path.join(FIXTURES, src));
  const mp = path.join(dir, 'manifest.json'), m = JSON.parse(fs.readFileSync(mp, 'utf8'));
  const run = new Date(Math.floor((Date.now() - ageH * 3600e3) / 3600e3) * 3600e3);
  m.run = run.toISOString().slice(0, 16) + 'Z';
  m.generated = new Date(run.getTime() + 9.5 * 3600e3).toISOString().slice(0, 16) + 'Z';
  for (const f of dropFields) delete m.fields[f];
  if (dropFields.length && Array.isArray(m.probes)) m.probes = m.probes.filter((p) => !dropFields.includes(p.field));
  fs.writeFileSync(mp, JSON.stringify(m, null, 1));
  return dir;
}

/** Serve a data folder with no chunk files in it: every forecast chunk 404s, so the home card shows its load-failure state. */
export function brokenDir(name, src) {
  const dir = path.join(artifactsDir(), 'visual-live', name);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const from = path.join(FIXTURES, src);
  for (const f of fs.readdirSync(from)) if (!/\.bin$/.test(f)) fs.copyFileSync(path.join(from, f), path.join(dir, f));
  return dir;
}

export const serve = (dir) => startServer({ dataDir: dir });

/**
 * A server in front of `dir`'s server that holds every chunk (.bin) request until release(): the manifest and the page arrive, the forecast
 * does not, so the home card keeps its skeleton. Returns { baseUrl, release, close }.
 */
export async function holdChunks(dir) {
  const up = await startServer({ dataDir: dir });
  const upUrl = new URL(up.baseUrl);
  let open, gate = new Promise((r) => { open = r; });
  const proxy = http.createServer(async (req, res) => {
    if (/\.bin(\?|$)/.test(req.url)) await gate;
    const r = http.request({ host: upUrl.hostname, port: upUrl.port, path: req.url, method: req.method, headers: req.headers }, (u) => { res.writeHead(u.statusCode, u.headers); u.pipe(res); });
    r.on('error', () => { try { res.writeHead(502).end(); } catch {} });
    req.pipe(r);
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  const { port } = proxy.address();
  return {
    baseUrl: `http://127.0.0.1:${port}/`,
    release: () => open(),
    close: async () => { open(); proxy.closeAllConnections?.(); await new Promise((r) => proxy.close(() => r())); await up.close(); },
  };
}
