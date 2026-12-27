// Tour stop 14: the desktop divider (W4-06, Josh points 9, 5; design spec 4.7). Dragged with the real mouse to a wider panel, then
// folded to the 44 px rail with a double-click, then restored. Desktop only: on the phone the sheet's handle is the resize control.
import { mustBeVisible, ALLOW } from '../lib/steps.mjs';

export default {
  id: '14-divider',
  owner: 'W4-06',
  gate: true,
  viewports: ['desktop'],
  viewportReason: 'the divider and the fold button exist only in the docked desktop layout; the phone has the sheet (03-sheet-snaps, 12-sheet)',
  allowOverlap: [...ALLOW.mapUnderControls],
  data: 'synthetic',
  async run(page, inp, { snap }) {
    await mustBeVisible(page, '#divider', 'the divider');
    await snap('default');
    await inp.drag('#divider', { by: { dx: 140, dy: 0 } });
    await inp.wait(400);
    await snap('wider');
    await inp.drag('#divider', { by: { dx: -300, dy: 0 } });
    await inp.wait(400);
    await snap('narrowest');
    await inp.click('#divider', { count: 2 });
    await inp.wait(500);
    await snap('folded');
    await inp.click('#btn-fold');
    await inp.wait(500);
    await mustBeVisible(page, '#home', 'the story panel');
  },
};
