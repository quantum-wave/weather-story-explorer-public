import { SHOWN } from './coverage.mjs';
import { focused, still } from '../../site/lib/input.mjs';
// Small helpers the stops share. Every one reaches its state the way a person does (input.mjs); none sets state directly.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The sheet's snap point as the app reports it. Reading state to check a stop did what it says is fine (14.1 rule 3). */
export const snapOf = (page) => page.eval(`document.getElementById('app')?.dataset.snap || ''`);

/** Phone: drag the sheet handle up (negative dy; left out: to half the screen) or down until the sheet reports `want`. Desktop: a no-op (the panel is docked). */
export async function dragSheet(page, inp, want, dy) {
  if (!inp.phone) return;
  // the resting sheet is as tall as its content, so "half" (42% of the screen, or 48 px above the sheet: layout.js) is reached by the distance to it, not by a fixed one
  if (dy === undefined) for (let was = -1, h = 0, n = 0; n < 40; n++, was = h) { // measured once the sheet stands still: a page just opened may still be moving it
    h = await page.eval(`document.getElementById('home').getBoundingClientRect().height`);
    if (h === was) break;
    await sleep(120);
  }
  if (dy === undefined) dy = await page.eval(`(() => { const h = document.getElementById('home').getBoundingClientRect().height; return Math.round(h - Math.max(innerHeight * 0.45, h + 48)); })()`);
  await inp.drag('#sheet-handle', { by: { dx: 0, dy } });
  await sleep(700);
  const got = await snapOf(page);
  if (got !== want) throw new Error(`dragging the sheet handle by ${dy}px left the sheet at "${got}", expected "${want}"`);
}

/** How long a stop waits for a state it has asked for. Some states arrive asynchronously (the place box's matches wait on the lazily
 *  fetched and parsed gazetteer, S-GAZLAZY), and on a loaded machine that took longer than the stop's fixed pause, so a single read
 *  failed a stop whose state was on its way. The state must still arrive: when it does not within this time the stop fails. */
export const VISIBLE_TIMEOUT_MS = 8000;

/** Throw unless `selector` has a visible box within `timeout` ms (polled): a stop that did not reach its state must fail rather than
 *  screenshot the wrong thing. `page.eval` is the CDP page's Runtime.evaluate of a fixed expression built here, not eval() of input. */
export async function mustBeVisible(page, selector, what, { timeout = VISIBLE_TIMEOUT_MS, interval = 50 } = {}) {
  const expr = `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })()`;
  const until = Date.now() + timeout;
  for (;;) {
    if (await page.eval(expr)) return;
    if (Date.now() >= until) throw new Error(`expected ${what || selector} to be on screen`);
    await sleep(interval);
  }
}

/** Throw unless `selector` is on screen the way the completeness probe counts it (coverage.mjs SHOWN): inside the viewport and every
 *  clipping ancestor, at least half in view. A stop that shows a state must show it in the frame, not hold it below the fold. */
export async function mustBeInView(page, selector, what) {
  const ok = await page.eval(`(() => { ${SHOWN} return shown(document.querySelector(${JSON.stringify(selector)})); })()`);
  if (!ok) throw new Error(`expected ${what || selector} to be in view in the frame (inside the viewport, not clipped)`);
}

/** Open the share sheet the way a person does at this width: the header's Share button on desktop; on the phone (where shell.css hides
 *  #btn-share below 900 px, spec 3.1) More, then the menu's Share item. */
export async function openShare(page, inp) {
  if (inp.phone) {
    await inp.activate('#btn-more');
    await page.waitFor(`!document.getElementById('display-menu').hidden`, { timeout: 5000 });
    await inp.activate('#display-menu [data-share]');
  } else await inp.activate('#btn-share');
}

/** Open quick add from the empty "people" row and type `text`, the way a person does (the field takes focus when opened). */
export async function openQuickAddAndType(page, inp, selector, text) {
  await still(page, selector); // the panel it lies in has come to rest, so the press lands on it
  await inp.activate(selector);
  await focused(page, selector);
  await inp.type(null, text, { delay: 12 });
  const got = await page.eval(`document.querySelector(${JSON.stringify(selector)}).value`);
  if (got !== text) throw new Error(`typing "${text}" left "${got}" in ${selector}`);
  await sleep(500);
}

/**
 * Type digits (MMDDYYYY) into a native date field with real key events. Measured finding (W1-01): with Emulation touch emulation
 * on, the same key events leave a date input empty; with it off they set it. So typing happens with touch emulation off for the
 * duration of the typing, and is switched back on after. The field is clicked at its left edge, the month segment.
 */
export async function typeDate(page, inp, selector, digits) {
  const touchOn = inp.phone;
  if (touchOn) await page.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  try {
    const r = await page.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: 'center' }); return true; })()`);
    await sleep(250);
    const p = await page.eval(`(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: b.left + 14, y: b.top + b.height / 2 }; })()`);
    await inp.click(p);
    await inp.type(null, digits, { delay: 25 });
  } finally { if (touchOn) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); }
  return page.eval(`document.querySelector(${JSON.stringify(selector)}).value`);
}

/**
 * The layout-assertion allowances that are true of the shell on every stop, each with its reason (spec 14.3: a declared pair is
 * judged by design, everything else still fails). A stop spreads the ones it meets into its own allowOverlap / allowTarget.
 */
export const ALLOW = {
  /** The map canvas is focusable and full-bleed, so it lies under every map control, the legend and the timeline by design. */
  mapUnderControls: [['#map', '*']],
};

/** Choose the chart ground ('paper' or 'night') in the Display menu, as a person does, and wait until the legend shows it. */
export async function chooseGround(page, inp, value) {
  await inp.activate(inp.phone ? '#btn-more' : '#btn-display');
  await page.waitFor(`!document.getElementById('display-menu').hidden`, { timeout: 5000 });
  await inp.activate(`#display-menu [data-group="chart"] button[data-value="${value}"]`);
  await page.waitFor(`document.getElementById('map-legend')?.dataset.ground === ${JSON.stringify(value)}`, { timeout: 5000 });
  await inp.key(null, 'Escape');
  await page.waitFor(`document.getElementById('display-menu').hidden`, { timeout: 5000 });
  await inp.wait(1000);
}
