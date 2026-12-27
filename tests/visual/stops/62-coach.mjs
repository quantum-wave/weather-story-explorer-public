// Tour stop 62: the first-visit coach (DESIGN-SPEC 5.3): one hint at a time, placed clear of the legend, the timeline and the map tools.
// The runner pre-marks the tips as seen for every other stop (a timed hint would land in their frames at a different moment each run);
// this stop says `coach: true` and waits for the first tip, then taps its Skip tips button.
import { mustBeInView, ALLOW } from '../lib/steps.mjs';

export default {
  id: '62-coach',
  owner: 'W4-02',
  gate: true,
  coach: true,
  viewports: ['phone', 'desktop'],
  allowOverlap: [...ALLOW.mapUnderControls],
  data: 'synthetic',
  async run(page, inp, { snap }) {
    await page.waitFor(`!!document.querySelector('#coach-hint')`, { timeout: 15000 });
    await inp.wait(500);
    await mustBeInView(page, '#coach-hint', 'the first tip');
    await snap('tip');
    await inp.activate('#coach-hint .coach-skip');
    await page.waitFor(`!document.querySelector('#coach-hint')`, { timeout: 3000 });
  },
};
