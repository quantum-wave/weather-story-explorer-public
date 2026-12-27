// The morning review page (W5-03; DESIGN-SPEC 14.2 TEST-14, W5-03 acceptance 4). One self-contained page Josh opens first:
//   1. the same Pattern frame on Paper and on Night, in the dark theme, phone and desktop, beside ECMWF's own 500 hPa anomaly chart;
//   2. each listed lens beside its reference chart (a lens with no reference chart says so);
//   3. the legend and the guide, as pictures and as the words the app ships;
//   4. the sf-microclimate-map screenshots beside this app's home and timeline;
//   5. Josh's five questions, answered with one tap and kept in the browser.
// Inputs are a tour run (tests/visual/run.mjs: <tour>/new/<stop>--<name>--<size>.png), the reference charts (<refs>/ec_*.png) and the sfmm
// screenshots (<sfmm>/*.png). The pictures are copied next to the page (img/) or, with --inline, embedded as data: URIs.
// node tests/review/build.mjs [--tour dir] [--refs dir] [--sfmm dir] [--out dir] [--inline] [--strict]
// A picture that is not there is shown as a labelled gap on the page and listed on stdout; --strict also exits 1 (the morning build).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { artifactsDir } from '../site/lib/artifacts.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');

/** Josh's questions (DESIGN-SPEC W5-03). `options` are the answers; the last line of each is what the answer changes. */
export const QUESTIONS = [
  { id: 'ground', q: 'Paper or Night in the dark theme?', options: ['Paper', 'Night'], hint: 'Section 1. Paper shows the published ECMWF hex values; Night is a construction that keeps the same bands readable on dark. The default stays Paper until you say otherwise.' },
  { id: 'contour', q: '6 dam or 4 dam lines?', options: ['6 dam (as built)', '4 dam'], hint: 'ECMWF draws its height lines every 6 dam; 4 dam is busier but shows weaker troughs. Look at the height lines in section 1.' },
  { id: 'explain', q: 'Does the explanation answer "am I looking at the pressure anomaly?"', options: ['Yes', 'Partly', 'No'], hint: 'Section 3: the legend and the guide, as the app words them.' },
  { id: 'finished', q: 'Does this feel as finished as the SF microclimate map?', options: ['Yes', 'Close', 'No'], hint: 'Section 4: the same screens side by side.' },
  { id: 'elements', q: 'Which element did points 4 and 14 mean?', options: ['Point 4: the "unselected sun" label', 'Point 14: the blue and yellow wire', 'Both are gone', 'Something else (write it below)'], hint: 'Point 4 was "what is unselected sun"; point 14 was "Pattern, ERA5: what is the blue and the yellow wire". Say which element on screen you meant, so it is checked off against the right thing.' },
];

/** Each lens, the tour frame that shows it, and the reference chart it is judged against (REFERENCES.md). */
export const LENS_PAIRS = [
  { id: 'pattern', name: 'Pattern', frame: '20-map-pattern--regional', night: '21-map-night--regional', ref: 'ec_extended_anomaly_z500.png', refNote: 'ECMWF extended-range 500 hPa height anomaly (REF-20, REF-21).' },
  { id: 'jet', name: 'Jet stream', frame: '26-jet--zoom1', ref: 'ec_medium_mslp_wind200.png', refNote: 'ECMWF 200 hPa wind speed (REF-22).' },
  { id: 'storms', name: 'Storms and rain', frame: '32-storms--regional', ref: 'ec_medium-rain-acc.png', ref2: 'ec_medium_mslp_wind850.png', refNote: 'ECMWF accumulated rain and sea-level pressure (REF-24, REF-28).' },
  { id: 'airmass', name: 'Air mass', frame: '28-airmass--regional', ref: 'ec_extended-anomaly-2t.png', refNote: 'ECMWF temperature anomaly (REF-26).' },
  { id: 'rivers', name: 'Atmospheric rivers', frame: '29-rivers--regional', ref: null, refNote: 'No ECMWF chart exists for this: the thresholds are sourced (CW3E scale, REF-25), the colours are a construction.' },
  { id: 'confidence', name: 'Confidence', frame: '27-confidence--day10', ref: null, refNote: 'No reference chart: the forecasts-disagree scale is this design\'s own (DESIGN-SPEC 6.1).' },
];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

/**
 * Build the page. opts: { tour, refs, sfmm, out, inline, lensText }. Returns { file, missing: [labels], used: [files] }.
 * `lensText` is [{id, name, title, subtitle, guide}] (the words the app ships); read from site/js/lenses by default.
 */
export async function build(opts = {}) {
  const tour = path.resolve(opts.tour || path.join(artifactsDir(), 'visual'));
  const refs = path.resolve(opts.refs || process.env.WSE_REFERENCES || path.join(REPO, 'tests', 'visual', 'references'));
  const sfmm = path.resolve(opts.sfmm || path.join(refs, '..', 'sfmm'));
  const out = path.resolve(opts.out || path.join(artifactsDir(), 'review'));
  fs.mkdirSync(path.join(out, 'img'), { recursive: true });
  const missing = [], used = [];
  const cache = new Map();

  /** An <img> for a file (or a labelled gap). */
  function pic(file, label, cls = '') {
    if (!file || !fs.existsSync(file)) { missing.push(label); return `<div class="gap ${cls}" role="img" aria-label="missing: ${esc(label)}"><b>missing</b>${esc(label)}</div>`; }
    if (!cache.has(file)) {
      const ext = path.extname(file).toLowerCase();
      if (opts.inline) cache.set(file, `data:${MIME[ext] || 'application/octet-stream'};base64,${fs.readFileSync(file).toString('base64')}`);
      else { const name = `${cache.size}-${path.basename(file).replace(/[^A-Za-z0-9._-]/g, '_')}`; fs.copyFileSync(file, path.join(out, 'img', name)); cache.set(file, `img/${name}`); }
    }
    used.push(file);
    return `<img class="${cls}" src="${cache.get(file)}" alt="${esc(label)}" loading="lazy">`;
  }
  const fig = (file, label, cap, cls) => `<figure>${pic(file, label, cls)}<figcaption>${esc(cap)}</figcaption></figure>`;
  const frame = (base, vp) => path.join(tour, 'new', `${base}--${vp}.png`);
  /** The first of several frame names that exists (the legend stop names its open frame differently on the phone and the desktop). */
  const frameOf = (bases, vp) => bases.map((b) => frame(b, vp)).find((f) => fs.existsSync(f)) || frame(bases[0], vp);

  // ---- 1. Paper and Night ----
  // each cell carries its own label (ground and size), so a phone-width page that stacks the cells still says which is which
  const cell = (g, vp, cls) => `<div class="gcell ${g.toLowerCase()} ${cls}"><h3 class="gh">${g} ground, ${vp}</h3>${fig(frame(`63-ground-compare--dark-${g.toLowerCase()}`, vp), `${g} ground, dark theme, ${vp}`, `${g}, dark theme (${vp})`)}</div>`;
  const groundCols = `<div class="ground">
    ${cell('Paper', 'phone', 'phone')}${cell('Night', 'phone', 'phone')}${cell('Paper', 'desktop', 'desktop')}${cell('Night', 'desktop', 'desktop')}`;
  const ecmwf = fig(path.join(refs, 'ec_extended_anomaly_z500.png'), 'ECMWF 500 hPa height anomaly (ec_extended_anomaly_z500.png)', 'ECMWF 500 hPa height anomaly: the chart this one is judged against', 'ref');

  // ---- 2. lenses ----
  const lensRows = LENS_PAIRS.map((l) => `<article class="lens" id="lens-${l.id}"><h3>${esc(l.name)}</h3><p class="note">${esc(l.refNote)}</p><div class="row">
      ${['phone', 'desktop'].map((vp) => fig(frame(l.frame, vp), `${l.name}, ${vp}`, `${l.name} (${vp})`)).join('')}
      ${l.night ? fig(frame(l.night, 'desktop'), `${l.name} on Night, desktop`, `${l.name} on Night (desktop)`) : ''}
      ${l.ref ? fig(path.join(refs, l.ref), `reference: ${l.ref}`, `Reference: ${l.ref}`, 'ref') : `<div class="noref">no reference chart</div>`}
      ${l.ref2 ? fig(path.join(refs, l.ref2), `reference: ${l.ref2}`, `Reference: ${l.ref2}`, 'ref') : ''}
    </div></article>`).join('');

  // ---- 3. legend and guide: pictures and words ----
  let lensText = opts.lensText;
  if (!lensText) {
    try {
      const mod = await import(pathToFileURL(path.join(REPO, 'site', 'js', 'lenses', 'index.js')).href);
      lensText = mod.LENSES.filter((l) => l.implemented).map((l) => ({ id: l.id, name: l.name || l.id, title: l.blurb || '', subtitle: '', guide: ['answer', 'what', 'read'].map((k) => l.guide?.[k]).filter(Boolean).join(' ') }));
    } catch (e) { lensText = []; missing.push(`lens descriptor text (${String(e.message).slice(0, 60)})`); }
  }
  const words = lensText.map((l) => `<li><b>${esc(l.name || l.id)}</b>${l.title ? `: ${esc(l.title)}` : ''}${l.subtitle ? `. ${esc(l.subtitle)}` : ''}${l.guide ? `<br><span class="guide">${esc(l.guide)}</span>` : ''}</li>`).join('');
  const legendGuide = `<div class="row gl">
      ${['phone', 'desktop'].map((vp) => fig(frameOf(['24-legend--open', '24-legend--expanded'], vp), `legend open, ${vp}`, `The legend, open (${vp})`)).join('')}
      ${['phone', 'desktop'].map((vp) => fig(frame('60-guide--answer', vp), `guide, answer first, ${vp}`, `The guide: the answer first (${vp})`)).join('')}
    </div>${words ? `<h4>The words the app ships, per lens</h4><ul class="words">${words}</ul>` : ''}`;

  // ---- 4. sfmm ----
  const sfmmFiles = fs.existsSync(sfmm) ? fs.readdirSync(sfmm).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort() : [];
  const pickSf = (re) => { const f = sfmmFiles.find((x) => re.test(x)); return f ? path.join(sfmm, f) : null; };
  const sfPairs = [
    { label: 'Home', sf: pickSf(/phone/i), ours: frame('30-home--week', 'phone'), cap: 'phone' },
    { label: 'Home', sf: pickSf(/desktop/i), ours: frame('30-home--week', 'desktop'), cap: 'desktop' },
    { label: 'Timeline', sf: pickSf(/timeline/i) || pickSf(/phone/i), ours: frame('50-timeline', 'phone'), cap: 'phone' },
    { label: 'Timeline', sf: pickSf(/timeline/i) || pickSf(/desktop/i), ours: frame('50-timeline', 'desktop'), cap: 'desktop' },
  ];
  const sfRows = sfPairs.map((p) => `<div class="row sfpair"><h4>${esc(p.label)} (${p.cap})</h4>${fig(p.sf, `sf-microclimate-map, ${p.label} ${p.cap}`, `sf-microclimate-map (${p.cap})`, 'ref')}${fig(p.ours, `weather-story-explorer ${p.label} ${p.cap}`, `Weather Story, ${p.label.toLowerCase()} (${p.cap})`)}</div>`).join('');

  // ---- stop table: what the tour covers ----
  let cover = '';
  const cj = path.join(tour, 'coverage.json');
  if (fs.existsSync(cj)) {
    const c = JSON.parse(fs.readFileSync(cj, 'utf8'));
    cover = `<details><summary>What the tour covered (${c.phone.length} states at phone, ${c.desktop.length} at desktop)</summary><p class="tags"><b>Phone</b> ${c.phone.map(esc).join(' &middot; ')}</p><p class="tags"><b>Desktop</b> ${c.desktop.map(esc).join(' &middot; ')}</p></details>`;
  }
  const sheet = fs.existsSync(path.join(tour, 'contact-sheet.html')) ? '<p>The full contact sheet, every stop: <code>contact-sheet.html</code> in the tour folder.</p>' : '';

  const qHtml = QUESTIONS.map((q, i) => `<fieldset data-q="${q.id}"><legend>${i + 1}. ${esc(q.q)}</legend><p class="hint">${esc(q.hint)}</p>
      <div class="opts">${q.options.map((o, k) => `<label><input type="radio" name="${q.id}" value="${esc(o)}"> ${esc(o)}</label>`).join('')}</div>
      <textarea name="${q.id}-note" rows="2" placeholder="Anything else"></textarea></fieldset>`).join('');

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Weather Story: morning review</title>
<style>
:root { --bg:#f6f4ef; --card:#fff; --ink:#1a1d21; --ink2:#55595f; --rule:#d9d5cb; --accent:#b4501c; color-scheme: light; }
@media (prefers-color-scheme: dark) { :root { --bg:#15181c; --card:#1e2227; --ink:#eceae4; --ink2:#a4a8ad; --rule:#343a41; --accent:#e8905a; color-scheme: dark; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.5 system-ui, -apple-system, sans-serif; }
main { max-width: 1480px; margin: 0 auto; padding: 24px 16px 80px; }
h1 { font: 600 28px/1.2 Georgia, serif; margin: 0 0 4px; }
h2 { font: 600 20px/1.3 Georgia, serif; margin: 48px 0 8px; padding-top: 16px; border-top: 1px solid var(--rule); }
h3 { font-size: 16px; margin: 20px 0 4px; } h4 { font-size: 14px; margin: 16px 0 4px; color: var(--ink2); }
.lede, .note, .hint, figcaption { color: var(--ink2); }
.note, .hint { margin: 2px 0 8px; font-size: 14px; }
nav { display: flex; flex-wrap: wrap; gap: 8px 16px; margin: 12px 0; font-size: 14px; } nav a { color: var(--accent); }
.row { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; }
figure { margin: 0; flex: 0 1 auto; max-width: 100%; } figure img { display: block; max-width: 100%; height: auto; border: 1px solid var(--rule); border-radius: 6px; background: var(--card); }
.pair.phone img { max-width: min(100%, 300px); } .pair.desktop img { max-width: min(100%, 680px); } .pair { max-width: 100%; } .row > div { min-width: 0; max-width: 100%; }
.ground { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px 16px; align-items: start; }
.ground .gh { margin: 0 0 6px; } .gcell, .gref { min-width: 0; } .gcell img { width: 100%; } .gcell.phone img { max-width: 300px; }
@media (min-width: 1100px) {
  .ground { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.2fr); }
  .gcell.paper.phone { grid-column: 1; grid-row: 1; } .gcell.night.phone { grid-column: 2; grid-row: 1; }
  .gcell.paper.desktop { grid-column: 1; grid-row: 2; } .gcell.night.desktop { grid-column: 2; grid-row: 2; }
  .gref { grid-column: 3; grid-row: 1 / span 2; } }
.lens .row { display: grid; grid-template-columns: minmax(0, 230px) repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 16px; align-items: start; }
@media (max-width: 700px) { .lens .row { grid-template-columns: minmax(0, 1fr); } }
.sfpair { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 16px; }
.sfpair img { max-width: 100%; } .sfpair h4 { grid-column: 1 / -1; margin: 0; }
.gl figure { flex: 0 1 min(100%, 420px); } .gl img { width: 100%; }
figcaption { font-size: 13px; margin-top: 4px; }
.gap { min-width: min(100%, 220px); min-height: 120px; padding: 16px; border: 2px dashed var(--accent); border-radius: 6px; color: var(--ink2); font-size: 13px; } .gap b { display: block; color: var(--accent); }
.noref { padding: 16px; border: 1px dashed var(--rule); border-radius: 6px; color: var(--ink2); font-size: 13px; align-self: center; }
ul.words { padding-left: 18px; max-width: 920px; } ul.words li { margin: 8px 0; } .guide { color: var(--ink2); }
fieldset { border: 1px solid var(--rule); border-radius: 8px; background: var(--card); margin: 12px 0; padding: 12px 16px 16px; max-width: 760px; } legend { font-weight: 600; padding: 0 6px; }
.opts { display: flex; flex-wrap: wrap; gap: 8px 20px; margin: 8px 0; } .opts label { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; }
textarea { width: 100%; font: inherit; background: var(--bg); color: var(--ink); border: 1px solid var(--rule); border-radius: 6px; padding: 8px; }
details { margin: 16px 0; color: var(--ink2); } .tags { font-size: 12px; line-height: 1.7; }
code { font-size: 13px; }
</style></head><body><main>
<h1>Morning review</h1>
<p class="lede">Weather Story, redesigned overnight. Every picture is a real frame from the tour (phone 390 x 844, desktop 1440 x 900); the reference charts are ECMWF's and the sf-microclimate-map's own. Your five questions are at the end.</p>
<nav><a href="#ground">1. Paper and Night</a><a href="#lenses">2. The lenses</a><a href="#explain">3. Legend and guide</a><a href="#sfmm">4. Against the SF microclimate map</a><a href="#questions">5. Your questions</a></nav>
<h2 id="ground">1. The same Hemisphere frame on Paper and on Night, dark theme</h2>
<p class="note">Hemisphere at the opening time, so both arms (orange ridges, blue troughs), the unshaded gap and open ground show at both sizes. Nothing changes between each pair except the chart ground (Display, Chart). Beside them, the ECMWF chart the colours follow.</p>
${groundCols}<div class="gref">${ecmwf}</div></div>
<h2 id="lenses">2. Each lens beside its reference chart</h2>
${lensRows}
<h2 id="explain">3. What the legend and the guide say</h2>
<p class="note">Read the legend and the first screen of the guide as someone who has never seen the chart: do they answer "am I looking at the pressure anomaly"?</p>
${legendGuide}
<h2 id="sfmm">4. Against the SF microclimate map</h2>
<p class="note">Left: sf-microclimate-map. Right: this app, same width. The question is polish: spacing, type, cards, the timeline.</p>
${sfRows}
<h2 id="questions">5. Your questions</h2>
<form id="qs" onsubmit="return false">${qHtml}</form>
<p class="note">Answers are kept in this browser only (they are not sent anywhere); copy them from here into the chat.</p>
${cover}${sheet}
</main>
<script>
(() => { const K = 'wse.review.v1'; let st = {}; try { st = JSON.parse(localStorage.getItem(K) || '{}'); } catch (e) {}
  const f = document.getElementById('qs'); const save = () => { try { localStorage.setItem(K, JSON.stringify(st)); } catch (e) {} };
  for (const el of f.elements) { if (!el.name) continue; if (el.type === 'radio') { if (st[el.name] === el.value) el.checked = true; } else if (st[el.name]) el.value = st[el.name]; }
  f.addEventListener('change', (e) => { const el = e.target; if (el.name) { st[el.name] = el.value; save(); } });
  f.addEventListener('input', (e) => { const el = e.target; if (el.tagName === 'TEXTAREA') { st[el.name] = el.value; save(); } });
})();
</script></body></html>
`;
  const file = path.join(out, 'review.html');
  fs.writeFileSync(file, html);
  return { file, missing: [...new Set(missing)], used: [...new Set(used)] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const r = await build({ tour: opt('--tour'), refs: opt('--refs'), sfmm: opt('--sfmm'), out: opt('--out'), inline: args.includes('--inline') });
  console.log(`REVIEW: ${r.file} (${r.used.length} pictures${r.missing.length ? `, ${r.missing.length} missing` : ''})`);
  for (const m of r.missing) console.log(`  missing: ${m}`);
  if (r.missing.length && args.includes('--strict')) { console.log('REVIEW: FAILED (--strict: a picture is missing)'); process.exit(1); }
  console.log('REVIEW: built');
}
