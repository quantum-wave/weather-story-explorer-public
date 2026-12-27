// Tour stop 23: the globe, chosen with the view switch and rotated by a real drag that starts on a visible part of the globe
// (not on the always-on legend or another control). Fails if the drag leaves the globe where it was. Owner W3-03.
import { mustBeVisible, ALLOW } from '../lib/steps.mjs';

// Reading the renderer to pick a start point is fine (14.1 rule 3); the rotation itself is made by real input.
const FIND_START = `(() => {
  const map = document.querySelector('#map'), r = map.getBoundingClientRect(), R = window.__wse.renderer;
  const free = []; // the free points on the globe; the drag starts nearest their middle, well inside the rim (the canvas runs on under the phone's sheet, so its own middle is no guide)
  for (let y = r.top + 24; y < r.bottom - 24; y += 12) for (let x = r.left + 24; x < r.right - 24; x += 12) {
    if (document.elementFromPoint(x, y) !== map) continue;
    const ll = R.invert([x - r.left, y - r.top]);
    if (!ll || !isFinite(ll[0]) || !isFinite(ll[1])) continue;
    free.push({ x, y });
  }
  if (!free.length) return null;
  const mean = (k) => free.reduce((a, p) => a + p[k], 0) / free.length, cx = mean('x'), cy = mean('y'), d = (p) => Math.hypot(p.x - cx, p.y - cy);
  return free.reduce((a, p) => (d(p) < d(a) ? p : a));
})()`;

export default {
  id: '23-globe',
  owner: 'W3-03',
  gate: true,
  viewports: ['phone', 'desktop'],
  allowOverlap: [...ALLOW.mapUnderControls],
  data: 'synthetic',
  async run(page, inp) {
    await inp.activate('#view-switch [data-view="gl"]');
    await page.waitFor(`__wse.store.get().view === 'gl'`, { timeout: 5000 });
    await mustBeVisible(page, '#map', 'the map');
    await inp.wait(600);
    const rot0 = await page.eval(`JSON.stringify(__wse.renderer.getTransform().rot)`);
    const start = await page.eval(FIND_START);
    if (!start) throw new Error('no part of the globe is free of controls to start a drag on');
    await inp.drag({ x: start.x, y: start.y }, { by: { dx: -90, dy: 40 }, steps: 8, ms: 500 });
    await inp.wait(900);
    const rot1 = await page.eval(`JSON.stringify(__wse.renderer.getTransform().rot)`);
    if (rot0 === rot1) throw new Error(`dragging from (${Math.round(start.x)}, ${Math.round(start.y)}) left the globe unrotated (${rot0})`);
  },
};
