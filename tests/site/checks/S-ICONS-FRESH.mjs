// S-ICONS-FRESH: each committed icon PNG matches its SVG as this browser draws it now, so a PNG left stale after an SVG
// edit fails (fix: `node tools/make_icons.mjs`). Full tier only: anti-aliasing can differ a little between machines and
// browser builds, which must never block a live-data deploy (S-ICONS holds the deploy-tier part).
// Known positive, run every time: a one-colour change of 16 levels in favicon.svg is reported.
import { ICON_SOURCES, rasterise } from '../../../tools/make_icons.mjs';

export const id = 'S-ICONS-FRESH';
export const freshProfile = false;

/** Share of pixels whose largest channel difference exceeds 8, and the mean channel difference, between two PNG data URLs. */
async function diff(page, a, b) {
  return page.eval(`(async () => {
    const px = async (u) => { const i = new Image(); i.src = u; await i.decode();
      const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
      return g.getImageData(0, 0, i.width, i.height).data; };
    const [p, q] = await Promise.all([px(${JSON.stringify(a)}), px(${JSON.stringify(b)})]);
    if (p.length !== q.length) return { share: 1, mean: 255 };
    let s = 0, off = 0;
    for (let k = 0; k < p.length; k += 4) {
      let m = 0; for (let j = 0; j < 4; j++) { const d = Math.abs(p[k + j] - q[k + j]); s += d; if (d > m) m = d; }
      if (m > 8) off++;
    }
    return { share: off / (p.length / 4), mean: s / p.length };
  })()`);
}
/** True when two renders count as the same picture: under 1% of pixels off by more than 8, and a mean under 1.0. */
const same = (d) => d.share < 0.01 && d.mean < 1.0;

export async function run({ page, baseUrl, assert }) {
  await page.goto(baseUrl + 'how.html');
  const get = (p) => page.eval(`fetch(${JSON.stringify(p)}).then(async (r) => r.headers.get('content-type')?.includes('svg') ? r.text()
    : new Promise((res) => r.blob().then((b) => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b); })))`);
  const svgs = {};
  for (const [out, [src, size]] of Object.entries(ICON_SOURCES)) {
    svgs[src] ??= await get('icons/' + src);
    const now = 'data:image/png;base64,' + (await rasterise(page, svgs[src], size)).toString('base64');
    const d = await diff(page, now, await get('icons/' + out));
    assert.ok(same(d), `${out} no longer matches ${src} (${(d.share * 100).toFixed(2)}% of pixels off by more than 8, mean ${d.mean.toFixed(2)}): rerun node tools/make_icons.mjs`);
  }
  // known positive: shift the first colour of favicon.svg by 16 levels of red; the committed PNG must no longer match
  const fav = svgs['favicon.svg'];
  const hex = fav.match(/#([0-9a-f]{6})/i)[1];
  const shifted = (Math.min(255, parseInt(hex.slice(0, 2), 16) + 16)).toString(16).padStart(2, '0') + hex.slice(2);
  const bent = 'data:image/png;base64,' + (await rasterise(page, fav.replace('#' + hex, '#' + shifted), 32)).toString('base64');
  assert.ok(!same(await diff(page, bent, await get('icons/favicon-32.png'))), 'a 16-level colour change in favicon.svg must be reported');
}
