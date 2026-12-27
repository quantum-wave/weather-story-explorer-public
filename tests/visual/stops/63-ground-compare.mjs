// Tour stop 63: the same Pattern frame on the Paper ground and on the Night ground, both in the dark theme (the review page's first
// morning question, W5-03: "Paper or Night in the dark theme?"). The frame is Hemisphere at the opening time: both arms (the orange
// ridges and the blue troughs, the arm Night remaps), the unshaded gap inside +-2 dam and open ground all show at both sizes; Regional
// on the synthetic wave is one saturated orange ridge on the phone and cannot answer the question. The ground is chosen with the real
// Display menu (More on the phone); the camera, time, lens and view are untouched between the two frames, so the only difference on
// screen is the ground.
import { mustBeVisible, ALLOW, chooseGround } from '../lib/steps.mjs';

export default {
  id: '63-ground-compare',
  owner: 'W3-01',
  gate: true,
  viewports: ['phone', 'desktop'],
  allowOverlap: [...ALLOW.mapUnderControls, ['#display-menu', '#stage'], ['#display-menu', '#home'], ['#display-menu', '#timeline']],
  data: 'synthetic',
  theme: 'dark',
  async run(page, inp, { snap }) {
    await page.waitFor(`(async () => { const b = await import('/js/render/basemap.js'); return b.basemapTier && b.basemapTier() === 2; })()`, { timeout: 15000 });
    await mustBeVisible(page, '#map', 'the map');
    await inp.activate('#view-switch [data-view="nh"]');
    await page.waitFor(`__wse.store.get().view === 'nh'`, { timeout: 5000 });
    await inp.wait(900);
    await chooseGround(page, inp, 'paper');
    await snap('dark-paper');
    await chooseGround(page, inp, 'night');
    await snap('dark-night');
  },
};
