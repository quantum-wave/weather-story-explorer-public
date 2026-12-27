// Tour stop 24: the legend that teaches (Josh points 13 and 7). Phone: the 36 px collapsed row over the chart, then expanded by a tap.
// Desktop: the 320 px card open, then collapsed with its control. Reached by real taps and clicks.
import { mustBeVisible, ALLOW } from '../lib/steps.mjs';

export default {
  id: '24-legend',
  owner: 'W3-11',
  gate: true,
  viewports: ['phone', 'desktop'],
  allowOverlap: [...ALLOW.mapUnderControls],
  data: 'synthetic',
  async run(page, inp, { snap, viewport }) {
    await mustBeVisible(page, '#map-legend', 'the legend');
    await snap(viewport === 'phone' ? 'collapsed' : 'open');
    await inp.activate('#map-legend .mlg-toggle');
    await inp.wait(300);
    await snap(viewport === 'phone' ? 'expanded' : 'collapsed');
  },
};
