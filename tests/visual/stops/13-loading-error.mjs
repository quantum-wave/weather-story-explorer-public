// Tour stop 13: the map's status line while it loads, while only the first days are in, and when a layer failed to load (with Retry) and a toast with an action (design spec 8.5; Josh point 5).
// A chunk failure cannot be reached by input, so the stop raises the app's own failure event, data:error, and a toast through the
// module the app uses; the pixels are the app's real status and toast, and Retry is the real handler.
import { mustBeVisible, ALLOW } from '../lib/steps.mjs';

export default {
  id: '13-loading-error',
  owner: 'W3-05',
  gate: true,
  viewports: ['phone', 'desktop'],
  allowOverlap: [...ALLOW.mapUnderControls],
  data: 'synthetic',
  async run(page, inp, { snap }) {
    // the map's own status line in its three kinds, raised through the module the app uses (the app writes it while chunks load)
    const status = (call) => page.eval(`(async () => { const m = await import(new URL('js/ui/status.js', document.baseURI).href); ${call}; })()`);
    await status(`m.setStatus({ kind: 'loading', text: 'Loading the pressure pattern…' })`);
    await page.waitFor(`document.getElementById('map-status')?.dataset.kind === 'loading'`, { timeout: 3000 });
    await mustBeVisible(page, '#map-status', 'the loading line');
    await snap('loading');
    await status(`m.setStatus({ kind: 'partial', text: m.partialText(4) })`);
    await page.waitFor(`document.getElementById('map-status')?.dataset.kind === 'partial'`, { timeout: 3000 });
    await snap('partial');
    await status(`m.setStatus({ kind: '' })`);
    await page.eval(`(async () => {
      const st = await import(new URL('js/state.js', document.baseURI).href);
      st.bus.emit('data:error', { field: 'z500a', domain: 'np05', chunk: 'a', message: 'z500a.np05.a.bin corrupt' });
    })()`);
    await page.waitFor(`!!document.querySelector('#map-status .wse-status-retry')`, { timeout: 3000 });
    await mustBeVisible(page, '#map-status .wse-status-retry', 'the Retry button');
    await snap('layer-failed');
    await page.eval(`(async () => {
      const m = await import(new URL('js/ui/status.js', document.baseURI).href);
      m.showToast({ text: 'Could not copy the link', action: { label: 'Select and copy', run() {} }, ms: 60000 });
    })()`);
    await inp.wait(400);
    await mustBeVisible(page, '.wse-toast', 'the toast');
  },
};
