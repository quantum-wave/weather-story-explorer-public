// The Briefing's card (C1-03): renders any beat in any player state. It holds no data, no store and no player: the wiring tells it what
// to show (show, setState, setProgress, setStrip, setDate, setZoneCaption, then settle) and hears about presses through the callbacks.
// DOM: section#brief-card[role=region][aria-label=Briefing][data-chapter][data-beat][data-state][data-type]
//   .brief-face (the ground the card is painted on; its top edge eases when the height changes)
//   .brief-segs[role=progressbar] > .brief-group (one per chapter) > .brief-seg > i
//   .brief-main > .brief-text > .brief-names (.brief-kicker, .brief-title), .brief-note, .brief-body > .brief-line (0 to 2)
//               > .brief-proof > .brief-meta (.brief-date, .brief-label), .brief-strip, .brief-days, .brief-bar, .brief-stamp
//   .brief-controls > button[data-act] and .brief-set > button[data-act]; .brief-live[aria-live=polite].
// The card is as tall as its words, up to a limit (CARD_MAX): a longer sentence takes the next type step until the card is within it.
// How sure is words plus a bar under the days they cover, in the texture of the timeline's zones: solid (one high-resolution forecast),
// a dashed edge (the blend), hatch (pattern only). Never a colour from a field palette.
import { fitType } from '../ui/typefit.js';
import { heldDates } from '../ui/dom.js';

const TEXTURE = { hres: 'solid', blend: 'dashed', mean: 'hatch', 'hres-late': 'hatch' };
const HIDDEN_CHAPTERS = new Set(['title', 'end']);
/** The tallest a card may be, in px: one column (the phone) and two (a card at least TWO_COLUMNS wide). */
export const CARD_MAX = Object.freeze({ one: 296, two: 236 });
const TWO_COLUMNS = 620; // the card's width from which its words and its days stand side by side (brief.css, the container query)
const EASE = Object.freeze({ duration: 260, easing: 'cubic-bezier(.2, .7, .2, 1)' });
const stillness = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

function ensureCss() {
  if (document.getElementById('wse-brief-css')) return;
  const link = document.createElement('link');
  link.id = 'wse-brief-css'; link.rel = 'stylesheet'; link.href = new URL('../../css/brief.css', import.meta.url).href;
  document.head.append(link);
}

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const clamp01 = (x) => (x > 1 ? 1 : x > 0 ? x : 0);
const leadOf = (days) => (!days ? '' : days[0] === days[1] ? `Day ${days[0]}` : `Days ${days[0]}-${days[1]}`);
const MARKS = { prev: 'M6.5 1.5 2 6l4.5 4.5', next: 'M1.5 1.5 6 6l-4.5 4.5', pause: 'M1.5 1.5v9M6.5 1.5v9', play: 'M1.5 1.5v9L7 6z' };
const mark = (name) => { const s = el('span', 'brief-mark'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = `<svg viewBox="0 0 8 12"><path d="${MARKS[name]}"/></svg>`; return s; };

export function mountCard(root, handlers = {}) {
  ensureCss();
  const h = handlers;
  const card = el('section'); card.id = 'brief-card'; card.className = 'brief-card';
  card.setAttribute('role', 'region'); card.setAttribute('aria-label', 'Briefing');
  card.dataset.state = 'playing'; card.dataset.type = '1';

  const face = el('div', 'brief-face');
  const segs = el('div', 'brief-segs'); segs.setAttribute('role', 'progressbar'); segs.setAttribute('aria-label', 'Briefing progress');
  segs.setAttribute('aria-valuemin', '0'); segs.setAttribute('aria-valuemax', '100'); segs.setAttribute('aria-valuenow', '0');
  const kicker = el('p', 'brief-kicker'), title = el('h2', 'brief-title'), names = el('div', 'brief-names'); names.append(kicker, title);
  const note = el('p', 'brief-note'), body = el('div', 'brief-body'), text = el('div', 'brief-text'); text.append(names, note, body);
  const date = el('p', 'brief-date'), label = el('p', 'brief-label'), meta = el('div', 'brief-meta'); meta.append(date, label);
  const strip = el('div', 'brief-strip'); strip.hidden = true;
  const cols = el('div', 'brief-days'); cols.setAttribute('aria-hidden', 'true');
  const bar = el('div', 'brief-bar'); bar.setAttribute('aria-hidden', 'true'); bar.append(el('i'));
  const stamp = el('p', 'brief-stamp'); cols.hidden = bar.hidden = stamp.hidden = true;
  const proof = el('div', 'brief-proof'); proof.append(meta, strip, cols, bar, stamp);
  const main = el('div', 'brief-main'); main.append(text, proof);
  const controls = el('div', 'brief-controls'), set = el('div', 'brief-set');
  const live = el('div', 'brief-live'); live.setAttribute('aria-live', 'polite'); live.setAttribute('aria-atomic', 'true');

  const mk = (act, words, cb, before, after) => {
    const b = el('button', 'brief-btn'); b.type = 'button'; b.dataset.act = act;
    const w = el('span', 'brief-btn-text', words);
    if (before) b.append(mark(before)); b.append(w); if (after) b.append(mark(after));
    b.addEventListener('click', () => { if (cb) cb(); });
    b.say = (t, m) => { if (w.textContent === t) return; w.textContent = t; b.firstElementChild.replaceWith(mark(m)); };
    return b;
  };
  const bPrev = mk('prev', 'Back', () => h.onPrev?.(), 'prev');
  const bPause = mk('pause', 'Pause', () => { (state === 'paused' ? h.onResume : h.onPause)?.(); }, 'pause');
  const bNext = mk('next', 'Next', () => h.onNext?.(), null, 'next');
  const bClose = mk('close', 'Close', () => h.onClose?.());
  const bReplay = mk('replay', 'Replay', () => h.onReplay?.()); bReplay.prepend(el('span', 'brief-pill-mark')); bReplay.firstElementChild.setAttribute('aria-hidden', 'true');
  const bStay = mk('stay', 'Explore from here', () => h.onStay?.());
  const bAdd = mk('add', 'Add', () => h.onAdd?.());
  const bLink = mk('link', 'Copy link', () => h.onLink?.());
  set.append(bPrev, bPause, bNext, bStay, bAdd, bLink);
  controls.append(bReplay, set, bClose); // the reading order is the tab order
  card.append(face, segs, main, controls, live);
  root.append(card);
  bPause.focus({ preventScroll: true });

  let state = 'playing', beat = null, script = null, segIndex = -1, progress = 0, announced = null, zoneCaption = null, alive = true;
  let marks = [], tall = 0, ease = null; // the progress marks, in beat order; the height the card last settled at; the ground's motion while it runs ({ anim, most })

  /** One mark per beat between the title and the end, a group per run of beats of one chapter: the script decides how many. */
  function buildSegs(inner) {
    marks = [];
    const groups = [];
    inner.forEach((b, i) => {
      if (!i || inner[i - 1].chapter !== b.chapter) groups.push(el('span', 'brief-group'));
      const s = el('span', 'brief-seg'); s.append(el('i')); marks.push(s); groups.at(-1).append(s);
    });
    for (const g of groups) g.style.flexGrow = String(g.children.length);
    segs.replaceChildren(...groups);
  }

  function paint() {
    // the current mark fills with progress; a rewind beat empties instead
    marks.forEach((s, i) => {
      const done = segIndex < 0 ? (beat && beat.chapter === 'end') : i < segIndex;
      const cur = i === segIndex;
      const f = cur ? (beat.hook === 'rewind' ? 1 - progress : progress) : done ? 1 : 0;
      s.firstElementChild.style.transform = `scaleX(${f})`;
      s.dataset.state = cur ? 'current' : done ? 'done' : 'todo';
    });
    const n = marks.length || 1;
    const cur = segIndex < 0 ? (beat && beat.chapter === 'end' ? n : 0) : segIndex + progress;
    segs.setAttribute('aria-valuenow', String(Math.round((cur / n) * 100)));
  }

  function paintStamp() {
    const s = beat && beat.sure;
    const none = !s || HIDDEN_CHAPTERS.has(beat.chapter);
    stamp.hidden = cols.hidden = bar.hidden = none;
    if (none) { delete stamp.dataset.level; delete stamp.dataset.source; delete stamp.dataset.texture; delete stamp.dataset.phrase; strip.style.width = ''; return; }
    stamp.dataset.level = s.level; stamp.dataset.source = s.source; stamp.dataset.texture = bar.dataset.texture = TEXTURE[s.zone] || 'solid';
    stamp.toggleAttribute('data-phrase', !!s.phrase);
    const parts = [el('b', 'brief-stamp-lead', leadOf(s.days))];
    if (s.phrase) parts.push(' ', el('span', 'brief-stamp-phrase', s.phrase));
    const cap = zoneCaption != null ? zoneCaption : s.caption;
    if (cap) parts.push(' ', el('span', 'brief-stamp-cap', cap));
    stamp.replaceChildren(...parts);
    // the numbered days: the shortest of the app's own ranges (7, 10, 15) that holds the days claimed; the bar runs under exactly those
    const from = Math.max(1, Math.round(s.days[0])), to = Math.max(from, Math.round(s.days[1])), total = [7, 10, 15].find((n) => n >= to) || to;
    cols.style.gridTemplateColumns = `repeat(${total}, minmax(0, 1fr))`;
    cols.replaceChildren(...Array.from({ length: total }, (_, i) => el(i + 1 >= from && i < to ? 'b' : 'span', '', String(i + 1))));
    bar.firstElementChild.style.width = `${((to - from + 1) / total) * 100}%`; bar.firstElementChild.style.marginLeft = `${((from - 1) / total) * 100}%`;
    strip.style.setProperty('width', `${700 / total}%`); // the strip is seven days: one day to one column, whatever the range
  }

  function paintControls() {
    const ended = !!beat && beat.chapter === 'end';
    const hasPlace = !!script && script.beats.some((b) => b.chapter === 'people' || b.chapter === 'trip');
    const wasFocused = card.contains(document.activeElement) ? document.activeElement : null;
    bPause.hidden = bPrev.hidden = bNext.hidden = ended;
    bReplay.hidden = bStay.hidden = !ended;
    bAdd.hidden = !(ended && !hasPlace);
    bLink.hidden = !(ended && !!h.canLink?.()); // only when the link can name the briefed place's city
    if (state === 'paused') bPause.say('Play', 'play'); else bPause.say('Pause', 'pause');
    if (wasFocused && wasFocused.hidden) (ended ? bReplay : bPause).focus({ preventScroll: true });
  }

  /** The words under the bar may change while a beat plays (the sure chapter): their place is as tall as the tallest of them from its start. */
  function holdStamp() {
    stamp.style.minHeight = '';
    if (stamp.hidden || !beat?.zoneCaptions?.length) return;
    const was = zoneCaption; let max = 0;
    for (const z of beat.zoneCaptions) { zoneCaption = z.caption; paintStamp(); max = Math.max(max, stamp.offsetHeight); }
    zoneCaption = was; paintStamp();
    stamp.style.minHeight = `${max}px`;
  }

  /** The words take the first type step at which the card is within `max`. Beside the days (two columns) a smaller sentence helps only while it is the taller column. */
  function fitWords(max, two) {
    if (body.hidden || beat.chapter === 'end') card.dataset.type = '1';
    else fitType(card, () => { holdStamp(); return card.offsetHeight > max && !(two && text.offsetHeight <= proof.offsetHeight); });
    return card.offsetHeight <= max;
  }

  /** How much of the ground shows now, part-way through a motion or at rest. */
  const groundNow = () => (ease ? ease.most - (parseFloat(getComputedStyle(face).clipPath.slice(6)) || 0) : tall);
  function stopGround() { if (!ease) return; const { anim } = ease; ease = null; anim.cancel(); face.style.top = ''; }

  const api = {
    /** Show `b` (a Beat of `scr`, at position `index`). Announces the beat once when it changes. `settle` follows once its strip and date are in. */
    show(b, scr, index) {
      if (!alive) return;
      const inner = (scr.beats || []).filter((x) => !HIDDEN_CHAPTERS.has(x.chapter));
      if (script !== scr || marks.length !== inner.length) buildSegs(inner);
      beat = b; script = scr;
      card.dataset.chapter = b.chapter; card.dataset.beat = b.id; card.dataset.type = '1'; delete card.dataset.snug;
      segIndex = HIDDEN_CHAPTERS.has(b.chapter) ? -1 : inner.indexOf(b);
      progress = 0; zoneCaption = null;
      kicker.textContent = b.kicker || ''; kicker.hidden = b.chapter === 'title' || !b.kicker; // the title already says Briefing
      title.textContent = b.title || '';
      note.textContent = b.note || ''; note.hidden = !b.note;
      label.textContent = b.label || ''; label.hidden = !b.label;
      body.replaceChildren(...(b.lines || []).slice(0, 2).flatMap((t, i) => { const p = el('p', 'brief-line', heldDates(t)); return i ? [' ', p] : [p]; }));
      body.hidden = !(b.lines && b.lines.length);
      paintStamp(); paintControls(); paint();
      if (announced !== b.id) {
        announced = b.id;
        const said = b.chapter === 'title' ? b.label : [b.kicker, b.note, b.label].filter(Boolean).join(' · ');
        live.textContent = [said, b.title, ...(b.lines || [])].filter(Boolean).join('. ');
      }
    },
    /**
     * Fits what is on the card and returns its height. The words take the first type step at which the card is within its limit; when the
     * words that say how sure are what is too tall (a wider font wraps them), those step down once ([data-snug]). With `move` the new words
     * fade in and the top edge eases from the height it shows now, which mid-motion is between two beats' heights; everything below it stands still.
     */
    settle({ move = false, room = Infinity } = {}) {
      if (!alive || !beat) return { from: tall, to: tall };
      const two = card.clientWidth >= TWO_COLUMNS, max = Math.min(room, two ? CARD_MAX.two : CARD_MAX.one);
      const from = move ? groundNow() : tall; stopGround();
      delete card.dataset.snug; holdStamp();
      if (!fitWords(max, two)) { card.dataset.snug = ''; holdStamp(); fitWords(max, two); }
      const to = card.offsetHeight; tall = to;
      if (move && !stillness() && face.animate) {
        main.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { ...EASE, duration: 220 });
        if (from && from !== to) {
          const most = Math.max(from, to), r = getComputedStyle(face).borderRadius || '0px';
          face.style.top = `${to - most}px`;
          const mine = ease = { most, anim: face.animate([{ clipPath: `inset(${most - from}px 0 0 round ${r})` }, { clipPath: `inset(${most - to}px 0 0 round ${r})` }], EASE) };
          mine.anim.finished.then(() => { if (ease === mine) { ease = null; face.style.top = ''; } }, () => {}); // a later beat's motion owns the ground now
        }
      }
      return { from, to };
    },
    /** The map's own chip carries the data label on this layout: the card leaves it to the chip (brief.css, phone only). */
    setChip(on) { card.toggleAttribute('data-chip', !!on); },
    setState(s) {
      state = s; card.dataset.state = s;
      paintControls();
    },
    setProgress(p) { progress = clamp01(+p || 0); paint(); },
    setStrip(svg) {
      if (svg) { strip.innerHTML = svg; strip.hidden = false; } else { strip.replaceChildren(); strip.hidden = true; }
    },
    setDate(t) { date.textContent = t || ''; date.hidden = !t; },
    setZoneCaption(t) { zoneCaption = t; if (beat) paintStamp(); },
    height() { return card.offsetHeight; },
    /** The width the strip of the beat on the card is shown at: seven of the day columns. Drawn at that width its words keep their size. */
    stripWidth() { return Math.floor(proof.getBoundingClientRect().width * (cols.hidden ? 1 : 7 / cols.children.length)); },
    /** What rides on the card's top edge (the legend) moves with the same motion. */
    ride(node, by) { if (node && by && !stillness()) node.animate?.([{ transform: `translateY(${by}px)` }, { transform: 'none' }], EASE); },
    destroy() {
      if (!alive) return; alive = false;
      const had = card.contains(document.activeElement) || document.activeElement === document.body || !document.activeElement;
      card.remove();
      const pill = document.getElementById('brief-pill');
      if (had && pill && !pill.disabled) pill.focus({ preventScroll: true });
    },
  };
  return api;
}

/**
 * The start card a 'brief' link opens on (C2-02): '{place} · a {n}-second briefing', the sample label when the data is not live, one Play
 * button and a quieter 'Not now'. Centred on the chart; nothing plays until Play is pressed.
 * Escape is 'Not now'. set({title, sample}) rewrites its words.
 * DOM: section#brief-start[role=dialog], named by its title, > .brief-start-kicker (hidden with no label), h2.brief-start-title, button[data-act=play], button[data-act=dismiss].
 */
export function mountStartCard(root, { title, sample, onPlay, onDismiss } = {}) {
  ensureCss();
  const card = el('section'); card.id = 'brief-start'; card.className = 'brief-start';
  card.setAttribute('role', 'dialog'); card.setAttribute('aria-labelledby', 'brief-start-title');
  const kicker = el('p', 'brief-start-kicker'), head = el('h2', 'brief-start-title'); head.id = 'brief-start-title';
  card.append(kicker, head);
  const set = ({ title: t, sample: smp } = {}) => { head.textContent = t || 'A briefing'; kicker.textContent = smp || ''; kicker.hidden = !smp; };
  set({ title, sample });
  const row = el('div', 'brief-start-row');
  const play = el('button', 'brief-btn brief-start-play'); play.type = 'button'; play.dataset.act = 'play';
  const tri = el('span', 'brief-pill-mark'); tri.setAttribute('aria-hidden', 'true'); play.append(tri, el('span', 'brief-btn-text', 'Play'));
  const not = el('button', 'brief-btn', 'Not now'); not.type = 'button'; not.dataset.act = 'dismiss';
  row.append(play, not); card.append(row);
  root.append(card);
  let alive = true;
  const destroy = () => { if (!alive) return; alive = false; card.remove(); window.removeEventListener('keydown', before, true); window.removeEventListener('keydown', onKey); };
  const dismiss = () => {
    const had = card.contains(document.activeElement);
    destroy(); onDismiss?.();
    const pill = document.getElementById('brief-pill');
    if (had && pill && !pill.hidden && !pill.disabled) pill.focus({ preventScroll: true });
  };
  // Escape says 'Not now' from anywhere on the page, but only when nothing else has a use for it: what is open above the card is noted as
  // the key goes down (its own handler closes it on the way), and the card listens last.
  const ABOVE = '.wse-sheet-root, .modal-scrim, #layers-panel:not([hidden]), #display-menu:not([hidden]), #data-popover:not([hidden]), .tl-menu:not([hidden]), #readout[data-mode="pinned"]:not([hidden])';
  const TYPED = 'textarea, select, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"])';
  let busy = false;
  const before = (e) => { busy = !!document.querySelector(ABOVE) || !!e.target?.closest?.(TYPED); };
  const onKey = (e) => {
    if (e.key !== 'Escape' || busy || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault(); dismiss();
  };
  window.addEventListener('keydown', before, true);
  window.addEventListener('keydown', onKey);
  play.addEventListener('click', () => { destroy(); onPlay?.(); });
  not.addEventListener('click', dismiss);
  return { destroy, set, isOpen: () => alive };
}
