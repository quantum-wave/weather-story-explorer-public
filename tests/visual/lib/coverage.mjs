// The tour's completeness gate (W5-03; DESIGN-SPEC 14.2 TEST-1, W5-03 acceptance 1). Two parts, both pure functions of data:
//   staticProblems(stops)  every stop is gated, every stop in REQUIRED_STOPS still exists (a removed stop fails);
//   coverageProblems(frames)  the states the app was OBSERVED in across the gated frames of the run cover REQUIRED_TAGS at the sizes
//                          each tag names. The tags come from the page (PROBE reads the store and the DOM after the stop's own
//                          steps), never from a list the stop writes about itself, so a stop that stops reaching its state, or a
//                          deleted stop, leaves a tag uncovered and fails the run.
// A tag a viewport cannot show is not asked for there (the phone has a sheet, the desktop a docked panel).

/** Every stop the tour must keep. Deleting a file from tests/visual/stops/ fails the gate until this list is changed on purpose. */
export const REQUIRED_STOPS = [
  '00-boot', '01-views', '02-layers', '03-sheet-snaps', '04-quickadd', '05-edit-trip', '06-share', '07-themes',
  '10-shell', '11-expanded', '12-sheet', '13-loading-error', '14-divider',
  '20-map-pattern', '21-map-night', '22-linework', '22-linework-night', '23-globe', '24-legend', '25-layers', '26-jet', '27-confidence',
  '28-airmass', '29-rivers', '30-home', '31-trips', '32-storms', '40-add-flow', '50-timeline', '60-brief-card', '60-guide', '61-brief-flow', '61-readout', '62-coach', '63-ground-compare', '64-card-states', '70-share',
];

const BOTH = ['phone', 'desktop'];
const tags = (prefix, values, viewports = BOTH) => values.map((v) => ({ tag: `${prefix}:${v}`, viewports }));

/** What the tour must have seen, tag by tag. `viewports` names where. */
export const REQUIRED_TAGS = [
  ...tags('view', ['np', 'nh', 'gl', 'wm']), // Regional, Hemisphere, Globe, World
  ...tags('lens', ['z', 'j', 's', 'a', 'r', 'c']), // Pattern, Jet stream, Storms and rain, Air mass, Atmospheric rivers, Confidence
  ...tags('theme', ['dark', 'light']),
  ...tags('ground', ['paper', 'night']),
  ...tags('look', ['dark+paper', 'dark+night', 'light+paper']), // the Night ground only exists in the dark theme; light+night is not offered
  ...tags('sheet', ['peek', 'half', 'full'], ['phone']),
  ...tags('layout', ['expanded']),
  ...tags('layout', ['panel-min', 'folded'], ['desktop']), // the docked panel's divider: dragged to its narrowest, and folded to the rail
  ...tags('dialog', ['add', 'edit', 'share'], BOTH),
  ...tags('menu', ['display', 'layers', 'data'], BOTH),
  ...tags('guide', ['open']),
  ...tags('coach', ['hint']),
  ...tags('card', ['loading', 'failed', 'live', 'range10', 'range15', 'recorded', 'short-dataset', 'stale', 'very-stale', 'end-cell', 'no-clear-signal', 'rain-missing']),
  ...tags('trip', ['detail', 'broad', 'too-far', 'over']),
  ...tags('status', ['error', 'loading', 'partial']),
  ...tags('toast', ['shown']),
  ...tags('readout', ['open']),
];

/** In-page helper source: `shown(el)` is true when el's box, clipped to the viewport and to every overflow-clipping ancestor, keeps half its area. */
export const SHOWN = `
  // A state counts only when it is on screen: its element's box, clipped to the viewport and to every ancestor that clips overflow (a
  // scrolled-out home panel, a sheet below the fold), must keep at least half of its area. What the page holds off screen is not shown.
  const clipped = (el) => {
    const r0 = el.getBoundingClientRect();
    let x = Math.max(r0.left, 0), y = Math.max(r0.top, 0), r = Math.min(r0.right, document.documentElement.clientWidth), b = Math.min(r0.bottom, document.documentElement.clientHeight);
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { const ar = a.getBoundingClientRect(); if (cs.overflowX !== 'visible') { x = Math.max(x, ar.left); r = Math.min(r, ar.right); } if (cs.overflowY !== 'visible') { y = Math.max(y, ar.top); b = Math.min(b, ar.bottom); } }
    }
    return { w: r - x, h: b - y, area: Math.max(0, r - x) * Math.max(0, b - y), full: r0.width * r0.height };
  };
  const shown = (el) => {
    if (!el || el.hidden) return false;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; }
    const c = clipped(el);
    return c.full > 0 && c.w >= 4 && c.h >= 4 && c.area >= c.full * 0.5;
  };
`;

/**
 * Runs in the page: the tags that describe the state on screen. Read-only. Returns an array of strings.
 * The ground and the theme are read from the same places the legend and the document use, so a stop that sets the store but
 * whose chart did not follow is not credited.
 */
export const PROBE = `(() => {
  const out = [];
  ${SHOWN}
  const w = window.__wse;
  const s = (w && w.store && w.store.get && w.store.get()) || {};
  const $ = (q) => document.querySelector(q), $$ = (q) => [...document.querySelectorAll(q)];
  out.push('view:' + (s.view || ''));
  const lg = $('#map-legend');
  out.push('lens:' + ((lg && lg.dataset.lens) || s.lens || 'z'));
  const theme = document.documentElement.dataset.theme || '';
  const ground = (lg && lg.dataset.ground) || s.ground || 'paper';
  out.push('theme:' + theme, 'ground:' + ground, 'look:' + theme + '+' + ground);
  if (s.sheet) out.push('sheet:' + s.sheet);
  const app = $('#app');
  if (s.expanded || (app && app.dataset.expanded === 'true')) out.push('layout:expanded');
  const div = $('#divider');
  if (div && !div.hidden && div.getAttribute('aria-valuenow') && div.getAttribute('aria-valuenow') === div.getAttribute('aria-valuemin') && !(app && app.hasAttribute('data-folded'))) out.push('layout:panel-min');
  if (app && app.hasAttribute('data-folded')) out.push('layout:folded');
  const sh = $$('.wse-sheet-root').filter((r) => r.dataset.state === 'open' || r.dataset.state === 'opening').pop();
  if (sh) {
    const t = ((sh.querySelector('.wse-sheet-head h2, .wse-sheet-head [id]') || {}).textContent || '').toLowerCase();
    if (/share/.test(t)) out.push('dialog:share'); else if (/edit/.test(t)) out.push('dialog:edit'); else if (/add|new/.test(t)) out.push('dialog:add');
  }
  if (shown($('#display-menu'))) out.push('menu:display');
  if (shown($('#layers-panel'))) out.push('menu:layers');
  if (shown($('#data-popover'))) out.push('menu:data');
  if (shown($('.wse-sheet-root .gd, .gd-pop'))) out.push('guide:open');
  if (shown($('#coach-hint'))) out.push('coach:hint');
  const wk = $('#sec-week');
  if (wk) {
    // the words that are on screen: text elements that are shown (the card's rain and signal notes are read from these)
    let txt = '';
    const walker = document.createTreeWalker(wk, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (/\\S/.test(n.nodeValue) && n.parentElement && shown(n.parentElement)) txt += n.nodeValue + ' ';
    const titleEl = wk.querySelector('.sec-title');
    const title = titleEl && shown(titleEl) ? (titleEl.textContent || '').trim() : '';
    const skel = wk.querySelector('.skeleton'), retry = wk.querySelector('.retry-btn'), table = wk.querySelector('.daytable');
    const settled = !skel && !retry && !!table && shown(wk.querySelector('.strip-frame') || table); // the frame is the day table's window; the table itself can be wider (it scrolls)
    if (skel && shown(skel)) out.push('card:loading');
    if (retry && shown(retry)) out.push('card:failed');
    if (settled && (/^Your week$/.test(title) || /^Your next \\d+ days$/.test(title))) out.push('card:live');
    if (settled && /^Your next 10 days$/.test(title)) out.push('card:range10');
    if (settled && /^Your next 15 days$/.test(title)) out.push('card:range15');
    if (settled && /^A recorded week$/.test(title)) out.push('card:recorded');
    const note = wk.querySelector('.coverage-note');
    if (settled && (/^\\d+ days? of data$/.test(title) || (note && shown(note)))) out.push('card:short-dataset');
    const stale = wk.querySelector('.stale-head');
    if (settled && stale && shown(stale)) out.push(stale.classList.contains('very-stale') ? 'card:very-stale' : 'card:stale');
    const endCell = wk.querySelector('.end-cell'); // the note under the day table about days the run does not reach
    if (settled && endCell && shown(endCell)) out.push('card:end-cell');
    const loaded = !skel && !retry && !!table; // a shown sentence counts by itself: on a phone the table above it can be scrolled off
    if (loaded && /No clear signal/.test(txt)) out.push('card:no-clear-signal');
    if (loaded && /Rain isn.t in this run/.test(txt)) out.push('card:rain-missing');
  }
  for (const e of $$('#sec-trips [data-state]')) if (shown(e)) out.push('trip:' + e.dataset.state);
  const st = $('#map-status');
  if (st && st.dataset.kind && shown(st)) out.push('status:' + st.dataset.kind);
  if ($$('.wse-toast').some(shown)) out.push('toast:shown');
  if (shown($('#readout'))) out.push('readout:open');
  return [...new Set(out)];
})()`;

/** Problems with the set of stops on disk: an ungated stop, or a required stop that is gone. `stops` is loadStops()'s result. */
export function staticProblems(stops, required = REQUIRED_STOPS) {
  const problems = [];
  const ids = new Set(stops.map((s) => s.id));
  for (const s of stops) if (s.gate !== true) problems.push(`stop ${s.id} is not gated (gate: ${s.gate}): every stop must be gate: true${s.mvpReason ? ` (its reason: ${String(s.mvpReason).slice(0, 120)})` : ''}`);
  for (const id of required) if (!ids.has(id)) problems.push(`stop ${id} is required but is not in the tour (a removed stop fails the completeness check)`);
  for (const s of stops) if (!required.includes(s.id)) problems.push(`stop ${s.id} is not in REQUIRED_STOPS (tests/visual/lib/coverage.mjs): add it there so it cannot be dropped later`);
  for (const s of stops) for (const v of BOTH) if (!(s.viewports || BOTH).includes(v) && !String(s.viewportReason || '').trim()) problems.push(`stop ${s.id} does not run at ${v}: every stop runs at both sizes unless it states a viewportReason`);
  return problems;
}

/** Tags observed per viewport over the gated, error-free frames. Returns { phone: Set, desktop: Set }. */
export function observed(frames) {
  const by = { phone: new Set(), desktop: new Set() };
  for (const f of frames) if (f.gate && !f.error && Array.isArray(f.tags) && by[f.viewport]) for (const t of f.tags) by[f.viewport].add(t);
  return by;
}

/** Required tags with no gated frame showing them. `required` defaults to REQUIRED_TAGS. */
export function coverageProblems(frames, required = REQUIRED_TAGS) {
  const seen = observed(frames);
  const problems = [];
  for (const { tag, viewports } of required) for (const v of viewports) if (!seen[v].has(tag)) problems.push(`nothing in the tour shows "${tag}" at ${v}`);
  return problems;
}

/**
 * Whether a tour run is held to the completeness gate, and against which lists. The gate holds a run that covers the whole tour: no
 * --only, no --viewports, and either the real stops folder (REQUIRED_STOPS and REQUIRED_TAGS) or a folder that comes with its own
 * required lists (--required file.json: { stops: [id], tags: [{ tag, viewports }] }, for the gate's own tests). Anything else is a
 * debugging run and says so.
 * @param {{only?: string[], viewports?: string[], stopsDir?: string, required?: {stops: string[], tags: object[]}}} o
 */
export function completenessPlan(o = {}) {
  if (o.only && o.only.length) return { full: false, why: '--only' };
  if (o.viewports && o.viewports.length) return { full: false, why: '--viewports' };
  if (o.stopsDir && !o.required) return { full: false, why: '--stops without --required' };
  return { full: true, stops: o.required ? o.required.stops : REQUIRED_STOPS, tags: o.required ? o.required.tags : REQUIRED_TAGS };
}

/**
 * Hold a finished tour result `r` ({ frames, problems, ok }) to the completeness gate: its problems gain every static and coverage
 * problem and `ok` follows. `stops` is loadStops()'s list of the folder the tour ran. Returns the tags seen per size.
 */
export function applyCompleteness(r, stops, plan) {
  r.problems.push(...staticProblems(stops, plan.stops), ...coverageProblems(r.frames, plan.tags));
  r.ok = r.problems.length === 0;
  return observed(r.frames);
}
