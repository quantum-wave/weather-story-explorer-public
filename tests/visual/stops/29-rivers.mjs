// Tour stop 29: the Atmospheric rivers lens (IVT) on the Paper ground: eight bands from 250 kg/m/s with nothing shaded below it
// and thin contours every 250, in Regional and Hemisphere (Josh point 15; DESIGN-SPEC 6.1, MET-10). The pixel measurements are
// S-LENS-B (on synthetic-15d); this stop puts the picture on the contact sheet.
// Owner W4-04.
// It runs on `synthetic-15d`, the fixture that carries ivt; a run without the field fails the stop rather than picture an empty map.
import { mustBeVisible, ALLOW } from '../lib/steps.mjs';

export default {
  id: '29-rivers',
  owner: 'W4-04',
  gate: true,
  viewports: ['phone', 'desktop'],
  allowOverlap: [...ALLOW.mapUnderControls],
  data: 'synthetic-15d',
  ground: 'paper',
  theme: 'light',
  async run(page, inp, { snap }) {
    await page.waitFor(`(async () => { const b = await import('/js/render/basemap.js'); return b.basemapTier && b.basemapTier() === 2; })()`, { timeout: 15000 });
    const has = await page.eval(`!!__wse.data.getManifest().fields.ivt`);
    const avail = await page.eval(`import('/js/lenses/index.js').then((m) => m.lens('r').available(__wse.data.getManifest()))`);
    if (!has || !avail.ok) throw new Error(`the Atmospheric rivers stop needs ivt: the manifest ${has ? 'has' : 'lacks'} it and rivers.available() says ${JSON.stringify(avail)}`);
    await page.eval(`__wse.store.set({ lens: 'r', t: 0 })`);
    await page.eval(`(async () => { await Promise.all(['g1', 'np05'].map((d) => __wse.data.ensure('ivt', d, 0))); })()`);
    await mustBeVisible(page, '#map', 'the map');
    await inp.wait(900);
    await snap('regional');
    await inp.activate('#view-switch [data-view="nh"]');
    await page.waitFor(`__wse.store.get().view === 'nh'`, { timeout: 5000 });
    await inp.wait(900);
    await snap('hemisphere');
    await inp.activate('#view-switch [data-view="np"]');
    await page.waitFor(`__wse.store.get().view === 'np'`, { timeout: 5000 });
  },
};
