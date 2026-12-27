// Tour stop 03: the bottom sheet at its three snap points, reached by dragging its handle (Josh points 5, 10).
// On the desktop the panel is docked, so the frames repeat. Gated since W3-04: the layout assertions of spec 14.3 must pass at peek, half and full.
import { dragSheet } from '../lib/steps.mjs';

export default {
  id: '03-sheet-snaps',
  owner: 'W3-04',
  gate: true,
  // the map canvas lies under every map control
  allowOverlap: [['#map', '*']],
  viewports: ['phone', 'desktop'],
  data: 'synthetic',
  async run(page, inp, { snap }) {
    await snap('peek');
    await dragSheet(page, inp, 'half');
    await snap('half');
    await dragSheet(page, inp, 'full', -400);
  },
};
