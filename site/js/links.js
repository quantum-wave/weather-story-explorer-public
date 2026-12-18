// Deep links (SPEC section 7). Grammar lives in share/hashgrammar.js; this file ties it to the store.
//   formatHash(state)  -> '#np-zj-2026112212-sf'   (never a person's name or place)
//   parseHash(hash)    -> parts or null
//   applyHash(hash)    -> sets the store from a link, snapping the time to a real step; returns {applied, snapped, notice}
//   installLinks()     -> applies the opening hash, mirrors state into the hash (<= 2 per second), listens for hashchange
//   copyLink(opts)     -> copies canonicalUrl + hash; true on success ({brief: true}: the link opens the Briefing's start card)
//   openedBrief()      -> true when the page was opened by a link ending in 'brief' (read once, before the hash is mirrored)
import { store } from './state.js';
import * as data from './data/index.js';
import { isReservedHash, LENS_CODES, LENS_FILL } from './contract.js';
import { isMultiCase, caseForLens } from './data/kind.js';
import { buildHash, parseHash as parseGrammar, placeToken, placeIdOf, utcStamp, dateOfStamp, SF_FOCUS } from './share/hashgrammar.js';
import { nearestStep } from './share/meta.js';
import { formatValid } from './share/format.js';

export { parseGrammar as parseHash };

const HOUR = 3600e3;

const validLens = (l) => LENS_CODES.includes(l);

/** The field a state draws: its lens's fill (Pattern when the store has no lens yet). */
const fieldOfState = (state) => LENS_FILL[validLens(state.lens) ? state.lens : 'z'];

/** The valid time (UTC hour stamp) a link should carry for forecast hour t, snapped to a real step of the layer's field. */
function stampFor(state) {
  const field = fieldOfState(state);
  const ns = nearestStep(field, state.t);
  const t = ns ? ns.step : state.t;
  return utcStamp(new Date(Math.round(data.validTime(t).getTime() / HOUR) * HOUR));
}

/** The place token a state's link would carry: a gazetteer city of a focus that is not a person, else null. */
export function linkPlace(state = store.get()) {
  const f = state.focus;
  return f && f.kind !== 'person' ? placeToken(f.placeRef) : null;
}

/** State -> hash. A person's pin (focus.kind 'person', or no numeric gazetteer placeRef) contributes no place. */
export function formatHash(state = store.get(), { brief = false } = {}) {
  const place = linkPlace(state);
  const lens = validLens(state.lens) ? state.lens : 'z';
  return buildHash({ view: state.view, lens, jetline: !!state.overlays?.jetline, validTime: stampFor(state), place, brief: !!brief && !!place });
}

/** Resolve a place token to a focus. 'sf' is built in; other ids need `gazetteer.byId` (optional, see report). */
async function resolvePlace(token) {
  if (token === 'sf') return { ...SF_FOCUS };
  const id = placeIdOf(token);
  if (id == null) return null;
  try {
    const mod = await import('./pins/gazetteer.js');
    const city = await mod.byId?.(id) ?? await mod.gazetteer?.byId?.(id);
    if (city) return { lat: city.lat, lon: city.lon, label: city.name, kind: 'place', placeRef: city.id };
  } catch { /* unresolved: the view still opens at the linked time */ }
  return null;
}

/** The field a parsed link draws: its lens's fill (an old 't' link reads as the Air mass lens, hashgrammar). */
function linkField(p) {
  return LENS_FILL[p.lens] || LENS_FILL.z;
}

let noticeTimer = null;
export function showNotice(text) {
  if (typeof document === 'undefined') return;
  let el = document.getElementById('share-notice');
  if (!el) {
    el = document.createElement('div');
    el.id = 'share-notice'; el.className = 'share-notice';
    el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    document.body.append(el);
  }
  el.textContent = text; el.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el.hidden = true; }, 6000);
}

let applying = false;
/** Apply a link to the store. Ignores anything that is not ours (reserved names, #debug, junk). */
export async function applyHash(hash = location.hash) {
  const p = parseGrammar(hash);
  if (!p) return { applied: false, snapped: false, notice: null };
  applying = true;
  try {
    // The retired layers letters read as a lens and the Jet outline (hashgrammar parseHash): an old 'zj' link is the pattern with the
    // jet outline; a link with no letters ('0') shows the pattern.
    const lens = p.lens || 'z';
    const patch = { view: p.view, lens, overlays: { jetline: p.jetline } };
    const m = data.getManifest();
    // The link's time is read against the dataset it will be shown on: for a multi-case sample, the case that holds the
    // linked lens's field (MET-11); a recorded or live run has one clock and no case.
    const field = linkField(p);
    const caseId = isMultiCase(m) ? caseForLens(m, lens) : undefined;
    const steps = data.fieldSteps(field) || [];
    let notice = null, snapped = false;
    const asked = (dateOfStamp(p.validTime).getTime() - data.validTime(0, caseId).getTime()) / HOUR;
    if (steps.length) {
      const ns = nearestStep(field, asked);
      patch.t = ns.step;
      if (Math.abs(ns.step - asked) > 0.5) {
        snapped = true;
        const when = formatValid(data.validTime(ns.step, caseId));
        notice = `That moment is not in this forecast. Showing the nearest step: ${when.local}.`;
      }
    }
    const focus = p.place ? await resolvePlace(p.place) : null;
    if (focus) patch.focus = focus;
    patch.playing = false;
    store.set(patch);
    if (notice) showNotice(notice);
    return { applied: true, snapped, notice, place: p.place };
  } finally { applying = false; }
}

let installed = false, opened = false;
/** True when the page was opened by a link ending in 'brief' that applied (the Briefing shows its start card). */
export function openedBrief() { return opened; }
/** Call once after the manifest has loaded. Returns an uninstall function. */
export async function installLinks() {
  if (installed) return () => {};
  installed = true;
  const first = await applyHash(location.hash);
  opened = !!first.applied && !!parseGrammar(location.hash)?.brief;
  let last = 0, timer = null, lastWritten = '';
  const write = () => {
    timer = null; last = Date.now();
    try {
      const cur = location.hash.slice(1);
      if (cur === 'debug' || isReservedHash(cur)) return; // never clobber the debug readout or the host's own hashes
      const h = formatHash(store.get());
      if (h === lastWritten) return;
      lastWritten = h;
      history.replaceState(null, '', h);
    } catch { /* sandboxed frames may refuse; links still copy */ }
  };
  const schedule = () => {
    if (applying || timer) return;
    const wait = Math.max(0, 500 - (Date.now() - last));
    timer = setTimeout(write, wait);
  };
  const unsub = store.subscribe((_s, patch) => {
    if ('view' in patch || 'lens' in patch || 'overlays' in patch || 't' in patch || 'focus' in patch) schedule();
  });
  const onHash = () => { if (parseGrammar(location.hash) && location.hash !== lastWritten) applyHash(location.hash); };
  addEventListener('hashchange', onHash);
  schedule();
  return () => { unsub(); removeEventListener('hashchange', onHash); clearTimeout(timer); installed = false; };
}

let canonical;
async function canonicalUrl() {
  if (canonical !== undefined) return canonical;
  canonical = null;
  try {
    const res = await fetch('config.json');
    if (res.ok) canonical = (await res.json()).canonicalUrl || null;
  } catch { /* none */ }
  return canonical;
}
/** The shareable link: canonicalUrl (config.json) + hash; off the artifact the page's own address. */
export async function linkText(state = store.get(), opts = {}) {
  const base = (await canonicalUrl()) || (/^https?:/.test(location.href) ? location.href.split('#')[0] : '');
  return base + formatHash(state, opts);
}

export async function copyLink(opts = {}) {
  const text = await linkText(opts.state || store.get(), { brief: !!opts.brief });
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;opacity:0';
    document.body.append(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove();
    return !!ok;
  } catch { return false; }
}
