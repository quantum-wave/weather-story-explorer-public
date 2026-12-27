// Tour stop 64: the states of "Your week" that need a live run, a missing field or a forecast that does not arrive (DESIGN-SPEC 3.2): live
// fresh at 7, 10 and 15 days, stale and very stale, short of range (the end cell), a short dataset, a run without its rain fields, a card
// still loading and a card whose chunks failed. Each opens the app on its own data folder (tests/visual/lib/live.mjs); S-HOME asserts the
// words, this stop puts the card on the contact sheet and under the layout assertions. Owner W3-06.
import { dragSheet, mustBeVisible, mustBeInView, ALLOW } from '../lib/steps.mjs';
import { liveDir, brokenDir, holdChunks, serve } from '../lib/live.mjs';

const READY = `window.__wse && window.__wse.ready === true && window.__wse.storyReady === true`;

export default {
  id: '64-card-states',
  owner: 'W3-06',
  gate: true,
  viewports: ['phone', 'desktop'],
  allowOverlap: [...ALLOW.mapUnderControls],
  scrollers: ['.strip-wrap.dt-scroll'],
  data: 'synthetic-15d',
  async run(page, inp, { snap }) {
    const servers = [];
    const inView = (sel, what) => mustBeInView(page, sel, what);
    // open the app on a data folder and bring the week card into view (the sheet to half on the phone)
    const open = async (url, { story = true } = {}) => {
      page.baseUrl = url;
      await page.goto(url);
      await page.waitFor(story ? READY : `window.__wse && window.__wse.ready === true`, { timeout: 45000 });
      await page.waitFor(`!!document.querySelector('#sec-week .card')`, { timeout: 10000 });
      // the card is tall (head, range control, strip, notes): at the half snap the strip sits under the sheet's edge, so the phone takes the full snap
      if (inp.phone && (await page.eval(`document.getElementById('app')?.dataset.snap`)) === 'peek') { await dragSheet(page, inp, 'half'); await dragSheet(page, inp, 'full', -400); }
      await showCard();
    };
    // bring the week card into the frame: scroll the home panel until the card's top is at the top of the panel (the intro card and the
    // place head scroll away above it), then wait for the scroll to settle
    const showCard = async () => {
      await page.eval(`document.getElementById('sec-week').scrollIntoView({ block: 'start' })`);
      await inp.wait(500);
    };
    const live = async (name, src, o) => { const s = await serve(liveDir(name, src, o)); servers.push(s); return s.baseUrl; };
    try {
      const fresh = await live('fresh', 'synthetic-15d', { ageH: 6 });
      await open(fresh);
      await mustBeVisible(page, '#sec-week .strip-day', 'the week strip');
      await inView('#sec-week .strip-frame', 'the week strip');
      await snap('live-7');
      await inp.activate('#range-control .range-btn[data-range="10"]'); await inp.wait(900); await showCard();
      await inView('#sec-week .strip-frame', 'the 10-day strip');
      await snap('live-10');
      await inp.activate('#range-control .range-btn[data-range="15"]'); await inp.wait(900); await showCard();
      await inView('#sec-week .strip-frame', 'the 15-day strip');
      await snap('live-15');
      await open(await live('stale', 'synthetic-15d', { ageH: 30 }));
      await inView('#sec-week .stale-head', 'the stale note');
      await snap('stale');
      await open(await live('very-stale', 'synthetic-15d', { ageH: 60 }));
      await inView('#sec-week .stale-head.very-stale', 'the very-stale note');
      await snap('very-stale');
      await open(await live('short', 'recorded-min', { ageH: 6 }));
      await inp.activate('#range-control .range-btn[data-range="15"]'); await inp.wait(900); await showCard();
      await inView('#sec-week .strip-frame', 'the strip of a run that is short of the range');
      await inView('#sec-week .end-cell', 'the end cell');
      await snap('short-of-range');
      // a 36 h run spans two or three local days depending on the hour it started: take the first age that leaves fewer than three
      let short = false;
      for (const ageH of [6, 14, 22, 2]) {
        await open(await live(`tiny-${ageH}`, 'sample-min', { ageH }));
        if (await page.eval(`/^\\d+ days? of data$/.test(document.querySelector('#sec-week .sec-title')?.textContent.trim() || '')`)) { short = true; break; }
      }
      if (!short) throw new Error('no run age gave a dataset of fewer than three local days');
      await inView('#sec-week .coverage-note', 'the short-dataset note');
      await snap('short-dataset');
      await open(await live('no-rain', 'synthetic-15d', { ageH: 6, dropFields: ['tp6', 'pr1', 'pr10'] }));
      await inView('#sec-week .strip-frame', 'the strip of a run without rain');
      await snap('rain-missing');
      const hold = await holdChunks(liveDir('loading', 'synthetic-15d', { ageH: 6 })); servers.push(hold);
      await open(hold.baseUrl, { story: false });
      await page.waitFor(`!!document.querySelector('#sec-week .skeleton')`, { timeout: 10000 });
      await inView('#sec-week .skeleton', 'the loading skeleton');
      await snap('loading', { story: false });
      const broken = await serve(brokenDir('broken', 'synthetic')); servers.push(broken);
      await open(broken.baseUrl);
      await page.waitFor(`!!document.querySelector('#sec-week .retry-btn')`, { timeout: 15000 });
      // the map's own "couldn't load" banner sits under the sheet at the full snap (the sheet covers the map there), so this frame is taken at half
      if (inp.phone) { await dragSheet(page, inp, 'half', 300); await showCard(); }
      await inView('#sec-week .retry-btn', 'the Retry button'); // the runner takes the final frame
    } finally { for (const s of servers) await s.close().catch(() => {}); }
  },
};
