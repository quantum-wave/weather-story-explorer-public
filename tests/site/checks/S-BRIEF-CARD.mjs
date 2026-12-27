// S-BRIEF-CARD (C1-03): the Briefing's card and pill, alone, on tests/site/pages/brief-card.html (fixture beats, no app).
// At 390x844 and 1440x900 in both themes: DOM contract (CONCEPTS-REVIEW M9), box and font sizes, no clipped text within the height
// limit (296 px on the phone, 236 on the desktop: the type steps down until the card fits, and no further than the drawing does for a sentence of that length), contrast from resolved colours, button names, each callback fired by a real click or tap, focus in and back,
// one polite announcement per beat, reduced motion, the strip slot, the segments, the pill. Plus a source lint: no raw hex colour
// in brief.css, every var() it uses is defined in tokens.css, and card.js and pill.js import neither data, store nor player.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as inp from '../lib/input.mjs';

export const id = 'S-BRIEF-CARD';
export const freshProfile = true;
export const timeoutMs = 120000;

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..', '..');
const PAGE = fs.readFileSync(path.join(here, '..', 'pages', 'brief-card.html'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The smallest size the drawing gives a sentence of up to so many characters, on a card with the strip, its phrase and its caption (measured
// on the picked drawing, whose own steps fall at 57, 75 and 111 characters on the phone and 91 and 111 on the desktop; a few characters less here for wider fonts).
const FLOOR = { phone: [[50, 24], [69, 20], [100, 17]], desktop: [[79, 24], [110, 20]] };

function lint(assert) {
  const css = fs.readFileSync(path.join(REPO, 'site/css/brief.css'), 'utf8');
  const tokens = fs.readFileSync(path.join(REPO, 'site/css/tokens.css'), 'utf8');
  const hex = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/#[0-9a-fA-F]{3,8}\b/g);
  assert.ok(!hex, `brief.css has raw hex colours: ${hex}`);
  assert.ok(!/\b(rgba?|hsla?)\(/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'brief.css writes no rgb/hsl colour literal: colour comes from tokens.css custom properties');
  const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  for (const m of css.matchAll(/var\((--[\w-]+)/g)) assert.ok(defined.has(m[1]) || /^--brief-(dock|dock-wide|tl|card-h)$/.test(m[1]) // the wiring (C1-04) sets four inputs on #app: the gap above the timeline (phone, and from 700 px), the timeline's height and the card's height, each with a fallback
    || /^--(sheet|timeline)-h$/.test(m[1]) // the resting sheet's and the timeline's height (shell.css, layout.js): where the open map ends
    || (/^--brief-(press|rail)$/.test(m[1]) && css.includes(`${m[1]}: `)), // two mixes of tokens this file defines for itself
     `brief.css uses ${m[1]}, which tokens.css does not define`);
  for (const f of ['card.js', 'pill.js']) {
    const src = fs.readFileSync(path.join(REPO, 'site/js/brief', f), 'utf8');
    const imports = [...src.matchAll(/^\s*import[^;]*?from\s*['"]([^'"]+)['"]/gm), ...src.matchAll(/import\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    for (const i of imports) assert.ok(!/data|state|store|player|main|render|time\//.test(i), `${f} imports ${i}: the surface reaches no data facade, store or player`);
  }
}

/** Runs in the page: every text-bearing element of the card with its font size, clip state and contrast against its resolved ground. */
const MEASURE = `(() => {
  const card = document.getElementById('brief-card'); if (!card) return null;
  const parse = (s) => { const m = s.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const ground = (el) => { const chain = []; const face = parse(getComputedStyle(card.querySelector('.brief-face')).backgroundColor); for (let e = el; e; e = e.parentElement) { const c = e === card ? face : parse(getComputedStyle(e).backgroundColor); // the card is painted on its face layer
      if (c && c.a > 0) chain.push(c); if (c && c.a === 1) break; }
    let g = { r: 255, g: 255, b: 255, a: 1 }; const bodyBg = parse(getComputedStyle(document.body).backgroundColor); if (bodyBg && bodyBg.a === 1) g = bodyBg;
    for (let i = chain.length - 1; i >= 0; i--) g = over(chain[i], g); return g; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const cb = card.getBoundingClientRect();
  const texts = [];
  for (const el of card.querySelectorAll('*')) {
    if (el.closest('.brief-live') || el.closest('svg')) continue;
    if (!el.getClientRects().length) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const fg = parse(cs.color), bg = ground(el);
    texts.push({ cls: el.className || el.tagName, text: el.textContent.trim().slice(0, 40), size: parseFloat(cs.fontSize),
      clipH: el.scrollHeight - el.clientHeight - (cs.overflowY === 'visible' ? 3 : 0), /* nothing cuts it: a serif's descent runs up to 3 px past its line box */ clipW: el.scrollWidth - el.clientWidth, outside: Math.max(cb.left - r.left, r.right - cb.right, cb.top - r.top, r.bottom - cb.bottom),
      ratio: cr(over(fg, bg), bg), ellipsis: cs.textOverflow === 'ellipsis', trans: cs.transitionDuration, anim: cs.animationName });
  }
  const parts = (sel) => [...card.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return { text: e.textContent.trim(), w: r.width, h: r.height, tag: e.tagName }; });
  const cardCs = getComputedStyle(card);
  const all = [card, ...card.querySelectorAll('*')].map((e) => getComputedStyle(e)).map((c) => ({ t: c.transitionDuration, a: c.animationName }));
  const stage = document.getElementById('stage').getBoundingClientRect(), tl = document.getElementById('fake-timeline').getBoundingClientRect();
  const strip = card.querySelector('.brief-strip'), sb = strip && strip.getBoundingClientRect();
  const shown = (sel) => { const e = card.querySelector(sel); return e && e.getClientRects().length ? e.textContent.trim() : ''; };
  const rect = (sel) => { const e = card.querySelector(sel); const r = e && e.getBoundingClientRect(); return r && r.width ? { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height } : null; };
  return { vw: innerWidth, vh: innerHeight, box: { l: cb.left, t: cb.top, r: cb.right, b: cb.bottom, w: cb.width, h: cb.height }, stage: { l: stage.left, t: stage.top, r: stage.right, b: stage.bottom }, timelineTop: tl.top,
    attrs: { role: card.getAttribute('role'), label: card.getAttribute('aria-label'), chapter: card.dataset.chapter, beat: card.dataset.beat, state: card.dataset.state },
    kicker: card.querySelector('.brief-kicker')?.textContent.trim(), title: card.querySelector('.brief-title')?.textContent.trim(),
    lines: [...card.querySelectorAll('.brief-line')].map((e) => e.textContent.trim().replace(/\\u00a0/g, ' ')), date: card.querySelector('.brief-date')?.textContent.trim(),
    shownKicker: shown('.brief-kicker'), shownDate: shown('.brief-date'), label: shown('.brief-label'), note: shown('.brief-note'), type: card.dataset.type,
    groups: [...card.querySelectorAll('.brief-group')].map((g) => g.children.length), groupRects: [...card.querySelectorAll('.brief-group')].map((g) => { const r = g.getBoundingClientRect(); return [r.left, r.right]; }),
    days: (() => { const d = card.querySelector('.brief-days'); return d && d.getClientRects().length ? { total: d.children.length, bold: [...d.children].filter((e) => e.tagName === 'B').map((e) => +e.textContent), hidden: d.getAttribute('aria-hidden') } : null; })(),
    bar: rect('.brief-bar i'), barAll: rect('.brief-bar'), barTexture: card.querySelector('.brief-bar')?.dataset.texture, stampBox: rect('.brief-stamp'), controls: rect('.brief-controls'),
    stamp: (() => { const s = card.querySelector('.brief-stamp'); return s && s.getClientRects().length ? { level: s.dataset.level, source: s.dataset.source, text: s.textContent.replace(/\\s+/g, ' ').trim(), texture: s.dataset.texture } : null; })(),
    segs: (() => { const g = card.querySelector('.brief-segs'); return g ? { role: g.getAttribute('role'), now: g.getAttribute('aria-valuenow'), n: g.querySelectorAll('.brief-seg').length,
      fills: [...g.querySelectorAll('.brief-seg')].map((s) => { const i = s.firstElementChild.getBoundingClientRect(), o = s.getBoundingClientRect(); return o.width ? +(i.width / o.width).toFixed(2) : 0; }) } : null; })(),
    svgText: Math.min(...[...card.querySelectorAll('.brief-strip svg text')].map((t) => { const k = t.getScreenCTM(); return parseFloat(getComputedStyle(t).fontSize) * Math.sqrt(Math.abs(k.a * k.d - k.b * k.c)); })),
    strip: sb ? { h: sb.height, hasSvg: !!strip.querySelector('svg') } : null,
    buttons: parts('button'), texts, anims: all, live: [...card.querySelectorAll('[aria-live]')].map((e) => e.getAttribute('aria-live')),
    active: document.activeElement && (document.activeElement.id || document.activeElement.textContent.trim()),
    fontCard: cardCs.fontSize };
})()`;

export async function run({ page, baseUrl, assert }) {
  lint(assert);
  const VPS = [{ name: 'phone', w: 390, h: 844, phone: true }, { name: 'desktop', w: 1440, h: 900, phone: false }];
  const press = (vp, sel) => (vp.phone ? inp.tap(page, sel) : inp.click(page, sel));
  const btn = (name) => `#brief-card button[data-act="${name}"]`;
  let first = true;
  for (const vp of VPS) {
    for (const theme of ['light', 'dark']) {
      const label = `${vp.name}/${theme}`, LIM = vp.phone ? 296 : 236;
      await page.setViewport(vp.w, vp.h, 1);
      await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
      await page.goto(baseUrl + 'css/tokens.css'); // a static file on the site's origin (no app); the test page is written over it so /css and /js resolve
      await page.eval(`(() => { document.open(); document.write(${JSON.stringify(PAGE)}); document.close(); })()`);
      await page.waitFor('window.__briefReady === true', { timeout: 15000 });
      await page.eval(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`);
      await sleep(120);
      const show = (name, o = {}) => page.eval(`__brief.show(${JSON.stringify(name)}, ${JSON.stringify(o)})`);
      const m = async () => { await sleep(60); return page.eval(MEASURE); };
      const mw = async () => { await sleep(260); return page.eval(MEASURE); }; // past the 120 ms fill transition

      // ---- focus on open: the Pause button
      let s = await m();
      assert.equal(s.active, 'Pause', `${label}: focus is on Pause after open (was ${s.active})`);

      // ---- every fixture beat: contract, sizes, clipping, contrast
      const FIX = ['title', 'hold', 'home', 'person', 'trip', 'late', 'sure', 'rewind', 'since', 'live', 'end'];
      for (const name of FIX) {
        await show(name, { which: 'full', state: 'playing', progress: 0.4 });
        s = await m();
        const w = `${label}/${name}`;
        const fx = await page.eval(`__brief.fixtures[${JSON.stringify(name)}]`);
        assert.deepEqual([s.attrs.role, s.attrs.label, s.attrs.chapter, s.attrs.beat, s.attrs.state], ['region', 'Briefing', fx.chapter, fx.id, 'playing'], `${w}: region, label and data attributes`);
        assert.equal(s.kicker, fx.kicker, `${w}: the kicker is real text`);
        assert.equal(s.title, fx.title, `${w}: the title is real text`);
        assert.deepEqual(s.lines, fx.lines, `${w}: the lines are real text`);
        assert.equal(s.shownKicker, name === 'title' ? '' : fx.kicker, `${w}: the chapter's name shows (the opening's title says it already)`);
        assert.equal(s.label, fx.label, `${w}: the data label shows on the card while no chip on the map carries it`);
        assert.equal(s.note, fx.note || '', `${w}: the earlier run is named on the since beat, and only there`);
        assert.equal(s.date, 'Thu 4 pm', `${w}: the date is real text`);
        assert.equal(s.shownDate, vp.phone ? '' : 'Thu 4 pm', `${w}: the date shows on the wide card; on the phone the stamp over the map says it`);
        assert.equal(s.live.length, 1, `${w}: exactly one aria-live element`); assert.equal(s.live[0], 'polite', `${w}: polite`);
        // stamp
        if (fx.sure) {
          assert.ok(s.stamp, `${w}: a beat with sure carries a stamp`);
          assert.equal(s.stamp.level, fx.sure.level, `${w}: stamp level`); assert.equal(s.stamp.source, fx.sure.source, `${w}: stamp source`);
          const [a, b] = fx.sure.days; const lead = a === b ? `Day ${a}` : `Days ${a}-${b}`;
          assert.ok(s.stamp.text.includes(lead), `${w}: the stamp reads '${lead}' (got '${s.stamp.text}')`);
          assert.ok(s.stamp.text.includes(fx.sure.caption), `${w}: the stamp carries the zone caption`);
          if (fx.sure.phrase) assert.ok(s.stamp.text.includes(fx.sure.phrase), `${w}: the stamp carries the phrase`);
          assert.equal(s.stamp.texture, { hres: 'solid', blend: 'dashed', mean: 'hatch', 'hres-late': 'hatch' }[fx.sure.zone], `${w}: the stamp texture follows the zone`);
          // the numbered days and the bar say what the words say: the shortest range that holds the days, those days in bold, the bar under them
          const total = [7, 10, 15].find((n) => n >= b), col = s.barAll.w / total;
          assert.deepEqual([s.days.total, s.days.bold], [total, Array.from({ length: b - a + 1 }, (_, i) => a + i)], `${w}: days ${a} to ${b} stand out of ${total}`);
          assert.equal(s.days.hidden, 'true', `${w}: the numbers are decoration to a screen reader; the words say them`);
          assert.ok(Math.abs(s.bar.l - s.barAll.l - (a - 1) * col) < 1 && Math.abs(s.bar.w - (b - a + 1) * col) < 1, `${w}: the bar runs under exactly days ${a} to ${b}`);
          assert.equal(s.barTexture, s.stamp.texture, `${w}: the bar has the stamp's texture`);
        } else assert.equal(s.stamp, null, `${w}: no stamp on ${name}`);
        // geometry
        assert.ok(s.box.h <= LIM, `${w}: card height ${s.box.h.toFixed(1)} px within ${LIM} (type step ${s.type})`);
        if (name === 'live' || name === 'sure') assert.equal(s.type, '1', `${w}: a short sentence keeps the largest type`);
        if (vp.phone) {
          assert.ok(Math.abs(s.box.l) < 0.6 && Math.abs(s.vw - s.box.r) < 0.6, `${w}: the full width (${s.box.l}, ${s.vw - s.box.r})`);
          assert.ok(Math.abs(s.box.b - s.timelineTop) < 0.6, `${w}: standing on the timeline (bottom ${s.box.b}, timeline top ${s.timelineTop})`);
        } else {
          assert.ok(Math.abs(s.box.w - 752) < 0.6, `${w}: 752 px wide (${s.box.w})`);
          assert.ok(Math.abs((s.box.l + s.box.r) / 2 - (s.stage.l + s.stage.r) / 2) < 0.6 && Math.abs(s.timelineTop - s.box.b - 12) < 0.6, `${w}: centred, 12 px above the timeline (${s.box.l}..${s.box.r}, ${s.timelineTop - s.box.b})`);
        }
        // type, clipping, contrast
        for (const t of s.texts) {
          const cls = String(t.cls);
          assert.ok(t.size >= 13, `${w}: '${t.text}' ${t.size}px under 13`);
          if (/brief-line/.test(cls) && fx.lines.join('').length < 60 && name !== 'end') assert.ok(t.size >= 24, `${w}: a short sentence is the card's largest text (${t.size}px)`);
          assert.ok(t.clipH <= 0 && t.clipW <= 0 && !t.ellipsis, `${w}: '${t.text}' (${cls}) is clipped (scroll-client ${t.clipH} x ${t.clipW})`);
          assert.ok(t.outside <= 0.5, `${w}: '${t.text}' sticks out of the card by ${t.outside}`);
          assert.ok(t.ratio >= 4.5, `${w}: '${t.text}' (${cls}) contrast ${t.ratio.toFixed(2)} under 4.5`);
        }
        // controls
        const names = s.buttons.map((b) => b.text);
        const wantEnd = ['Replay', 'Explore from here', 'Close'];
        if (name === 'end') { assert.deepEqual(names.sort(), [...wantEnd].sort(), `${w}: end controls ${names}`); }
        else assert.deepEqual(names.sort(), ['Back', 'Close', 'Next', 'Pause'], `${w}: controls ${names}`);
        for (const b of s.buttons) {
          if (vp.phone) assert.ok(b.w >= 44 && b.h >= 44, `${w}: '${b.text}' ${b.w}x${b.h} under 44x44`);
          else assert.ok(b.h >= 32, `${w}: '${b.text}' ${b.h} px high under 32`);
        }
        if (!first) continue;
      }
      first = false;

      // ---- end beat with no people and no trip also offers Add; the full script does not
      await show('end', { which: 'noPeople' });
      s = await m();
      assert.deepEqual(s.buttons.map((b) => b.text).sort(), ['Add', 'Close', 'Explore from here', 'Replay'], `${label}: end of a script with no people and no trip offers Add`);
      for (const b of s.buttons) vp.phone ? assert.ok(b.w >= 44 && b.h >= 44, `${label}: end '${b.text}' ${b.w}x${b.h}`) : assert.ok(b.h >= 32);
      assert.ok(s.box.h <= LIM, `${label}: end card with Add is ${s.box.h} px high`);
      for (const t of s.texts) assert.ok(t.clipH <= 0 && t.clipW <= 0, `${label}: end '${t.text}' clipped`);

      // ---- paused: the button reads Play; a long zone caption set by the wiring does not clip
      await show('trip', { state: 'paused', caption: 'one forecast, no ensemble average in this run · pattern only' });
      s = await m();
      assert.equal(s.attrs.state, 'paused', `${label}: paused state`); assert.ok(s.buttons.some((b) => b.text === 'Play') && !s.buttons.some((b) => b.text === 'Pause'), `${label}: paused shows Play`);
      assert.ok(s.stamp.text.includes('one forecast, no ensemble average in this run'), `${label}: setZoneCaption replaces the caption`);
      assert.ok(s.box.h <= LIM, `${label}: the stamp with the longest caption is ${s.box.h.toFixed(1)} px high`);
      for (const t of s.texts) assert.ok(t.clipH <= 0 && t.clipW <= 0 && t.ratio >= 4.5, `${label}: long-caption beat '${t.text}' clipped or low contrast`);

      // ---- segments: one per beat except title and end; the current fills with progress; a rewind beat empties
      await show('home', { progress: 0.25 }); s = await mw();
      assert.equal(s.segs.role, 'progressbar', `${label}: segs role`); assert.equal(s.segs.n, 5, `${label}: five segments for a seven-beat script`);
      assert.deepEqual(s.groups, [1, 1, 1, 1, 1], `${label}: a group per chapter`);
      const fill1 = s.segs.fills[1]; const now1 = +s.segs.now;
      assert.deepEqual(s.segs.fills.slice(0, 1), [1], `${label}: earlier segments are full`); assert.deepEqual(s.segs.fills.slice(2), [0, 0, 0], `${label}: later segments are empty`);
      await page.eval(`__brief.card.setProgress(0.75)`); s = await mw();
      assert.ok(s.segs.fills[1] > fill1 && +s.segs.now > now1, `${label}: the current segment fills with setProgress (${fill1} -> ${s.segs.fills[1]}, now ${now1} -> ${s.segs.now})`);
      await show('rewind', { which: 'noPeople', progress: 0.2 }); s = await mw(); const r0 = s.segs.fills[2];
      await page.eval(`__brief.card.setProgress(0.8)`); s = await mw();
      assert.ok(s.segs.fills[2] < r0, `${label}: a rewind beat's segment empties as progress runs (${r0} -> ${s.segs.fills[2]})`);
      await show('title'); s = await mw(); assert.ok(s.segs.fills.every((f) => f === 0), `${label}: title: segments empty`);
      await show('end'); s = await mw(); assert.ok(s.segs.fills.every((f) => f === 1), `${label}: end: segments full`);

      // the marks are grouped by the script's own chapters: three beats of one chapter are one group of three, set apart from its neighbours
      await show('home', { which: 'grouped' }); s = await m();
      assert.deepEqual(s.groups, [2, 3, 1, 2, 1], `${label}: the groups follow the script's chapters (${s.groups})`);
      for (let i = 1; i < s.groupRects.length; i++) assert.ok(s.groupRects[i][0] - s.groupRects[i - 1][1] >= 8, `${label}: a gap between chapters`);

      // ---- the sentence keeps the size the drawing gives its length: with and without a zone's words over the strip, and when the column of days is what is tall
      {
        const cut = (n) => page.eval(`(() => { const f = __brief.fixtures, t = f.home.lines[1]; let k = ${n}; while (t[k] && t[k] !== ' ') k--; f.sized = { ...f.home, id: 'sized-${n}', lines: [t.slice(0, k)] }; __brief.scripts.full.beats[2] = f.sized; return k; })()`);
        const line = () => page.eval(`({ size: parseFloat(getComputedStyle(document.querySelector('.brief-line')).fontSize), h: document.getElementById('brief-card').offsetHeight, type: document.getElementById('brief-card').dataset.type })`);
        for (const [n, px] of FLOOR[vp.name]) for (const noted of [false, true]) {
          const k = await cut(n); await show('sized', { noted, chip: vp.phone }); const g = await line();
          assert.ok(g.size >= px && g.h <= LIM, `${label}: a ${k}-character sentence${noted ? " under a zone's words" : ''} is at least ${px} px, the card at most ${LIM} (${JSON.stringify(g)})`);
          const st = (await m()).svgText; if (noted) assert.ok(st >= 11.99, `${label}: the words on the strip are 12 px as shown (${st})`);
        }
        if (!vp.phone) { // three lines of caption make the days the taller column: a smaller sentence would win nothing
          await cut(50); await show('sized', { noted: true, caption: 'one forecast, no ensemble average in this run · pattern only · one forecast, no ensemble average in this run · pattern only · one forecast' });
          const g = await line(); assert.equal(g.size, 24, `${label}: the sentence keeps its size beside a taller column of days (${JSON.stringify(g)})`);
        }
        await page.eval(`__brief.scripts.full.beats[2] = __brief.fixtures.home`);
      }

      // ---- letters 4% wider (another platform's font): every beat is still within the limit and whole
      await page.eval(`(() => { const c = document.createElement('style'); c.id = 'wide'; document.head.append(c); const s = getComputedStyle(document.getElementById('brief-card')); const x = document.createElement('canvas').getContext('2d');
        x.font = '100px ' + s.fontFamily; const t = 'one high-resolution forecast, fairly sure of the timing'; const em = (x.measureText(t).width * 0.04 / t.length / 100).toFixed(4); c.textContent = '#brief-card * { letter-spacing: ' + em + 'em !important; }'; })()`);
      const tall = [];
      for (const name of FIX) for (const noted of [false, true]) {
        await show(name, { noted }); s = await m();
        if (s.box.h > LIM + 0.1) tall.push(`${label}/${name}: with 4% wider letters the card is ${s.box.h.toFixed(1)} px, at most ${LIM} (type step ${s.type}${noted ? ', a zone named' : ''})`);
        for (const t of s.texts) assert.ok(t.size >= 13 && t.clipH <= 0 && t.clipW <= 0 && t.outside <= 0.5, `${label}/${name}: with 4% wider letters '${t.text}' is whole, at ${t.size} px`);
      }
      assert.ok(!tall.length, tall.join('; '));
      await page.eval(`document.getElementById('wide').remove()`);

      // ---- the words under the bar change on the sure chapter: every one of them whole, the card one height from the chapter's start
      await show('sure'); s = await m(); const hSure = s.box.h, tSure = s.controls.t;
      for (const z of (await page.eval('__brief.fixtures.sure.zoneCaptions'))) {
        await page.eval(`__brief.card.setZoneCaption(${JSON.stringify(z.caption)})`); s = await m();
        assert.ok(s.stamp.text.includes(z.caption), `${label}: the caption reads '${z.caption}'`);
        assert.ok(Math.abs(s.box.h - hSure) < 0.6 && Math.abs(s.controls.t - tSure) < 0.6, `${label}: the card keeps its height under '${z.caption}' (${hSure} -> ${s.box.h})`);
        for (const t of s.texts) assert.ok(t.clipH <= 0 && t.clipW <= 0 && t.outside <= 0.5, `${label}: '${t.text}' is whole under '${z.caption}'`);
      }

      // ---- the chip on the map carries the label on the phone: then, and only there, the card leaves it out
      await show('hold', { chip: true }); s = await m();
      assert.equal(s.label, vp.phone ? '' : 'Recorded · 19 Nov · not live', `${label}: with the chip on the map the label is on the ${vp.phone ? 'chip' : 'card'}`);

      // ---- a new height: the card's box and its buttons are at rest at once, only the ground's top edge moves
      await show('title'); await m(); await show('person', { move: true });
      const mid = await page.eval(`(() => { const f = document.querySelector('.brief-face'), a = f.getAnimations(); a.forEach((x) => { x.pause(); x.currentTime = 1; }); const c = document.getElementById('brief-card').getBoundingClientRect();
        return { n: a.length, clip: getComputedStyle(f).clipPath, h: c.height, b: c.bottom, from: __brief.settled.from, to: __brief.settled.to, words: document.querySelector('.brief-main').getAnimations().length }; })()`);
      assert.ok(mid.n === 1 && mid.words === 1 && mid.to > mid.from && Math.abs(mid.h - mid.to) < 1.5, `${label}: one motion of the ground, one of the words (${JSON.stringify(mid)})`);
      assert.ok(parseFloat(mid.clip.slice(6)) > (mid.to - mid.from) * 0.9, `${label}: the ground starts at the old height (${mid.clip})`);
      await page.eval(`document.querySelector('.brief-face').getAnimations().forEach((x) => x.finish())`);
      // Next pressed again before the last motion is over: the ground goes on from the height it shows, and the older motion's end takes nothing from the newer
      {
        const g = await page.eval(`(async () => { const f = document.querySelector('.brief-face'), c = document.getElementById('brief-card'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
          const ground = () => { const r = f.getBoundingClientRect(), cs = getComputedStyle(f).clipPath, cut = cs === 'none' ? 0 : parseFloat(cs.slice(6)); return c.getBoundingClientRect().bottom - r.top - cut; };
          __brief.show('title'); await wait(40); const low = c.offsetHeight;
          __brief.show('person', { move: true }); f.getAnimations()[0].currentTime = 60; await wait(60); const a = f.getAnimations()[0], before = ground(), high = c.offsetHeight;
          __brief.show('title', { move: true }); const after = ground(), list = f.getAnimations(); a.finish?.call(a); await wait(30); const later = ground();
          const top = f.style.top; const now = f.getAnimations()[0]; now?.finish(); await wait(30); return { low, high, before, after, later, n: list.length, top, end: ground(), endTop: f.style.top }; })()`);
        assert.ok(g.before > g.low + 8 && g.before < g.high - 1, `${label}: the second press lands mid-motion (${JSON.stringify(g)})`);
        assert.ok(g.n === 1 && Math.abs(g.after - g.before) < 12, `${label}: the ground goes on from where it stands (${JSON.stringify(g)})`);
        assert.ok(g.top !== '' && g.later > g.low + 1 && g.later <= g.after + 1, `${label}: the older motion's end does not cut the newer one short (${JSON.stringify(g)})`);
        assert.ok(Math.abs(g.end - g.low) < 1 && g.endTop === '', `${label}: it comes to rest at the new height (${JSON.stringify(g)})`);
      }

      // ---- strip slot: shows the SVG, and takes no height without one
      await show('home'); s = await m();
      assert.ok(s.strip.hasSvg && s.strip.h > 20, `${label}: strip slot shows the SVG (${s.strip.h} px)`);
      await show('home', { withStrip: false }); s = await m();
      assert.ok(s.strip.h === 0, `${label}: with no strip the slot takes no height (${s.strip.h})`);

      // ---- announcements: once per beat change, not on progress or date ticks
      await show('hold'); await sleep(50);
      await page.eval(`(() => { const l = document.querySelector('#brief-card [aria-live]'); window.__ann = []; new MutationObserver(() => window.__ann.push(l.textContent)).observe(l, { childList: true, characterData: true, subtree: true }); })()`);
      await page.eval(`__brief.card.setProgress(0.6); __brief.card.setDate('Thu 5 pm'); __brief.card.setState('paused'); __brief.card.setState('playing');`);
      await show('hold', { progress: 0.9 }); await sleep(80);
      assert.equal(await page.eval('window.__ann.length'), 0, `${label}: no announcement without a beat change`);
      await show('sure'); await sleep(80);
      const ann = await page.eval('window.__ann');
      assert.ok(ann.length >= 1 && ann.at(-1).includes('Where the forecasts agree'), `${label}: a beat change is announced (${JSON.stringify(ann)})`);
      assert.ok(new Set(ann).size === 1 || ann.length === 1 || ann.slice(0, -1).every((a) => a === ''), `${label}: announced once (${JSON.stringify(ann)})`);

      // ---- callbacks fired by real clicks
      await show('home'); await page.eval('__brief.calls.length = 0'); await sleep(40);
      for (const [act, want] of [['pause', 'pause'], ['prev', 'prev'], ['next', 'next']]) {
        await press(vp, btn(act)); await sleep(40);
        assert.equal(await page.eval('__brief.calls.at(-1)'), want, `${label}: ${act} click fires ${want}`);
        if (act === 'pause') { await page.eval(`__brief.card.setState('paused')`); await press(vp, btn('pause')); await sleep(40); assert.equal(await page.eval('__brief.calls.at(-1)'), 'resume', `${label}: Play fires resume`); await page.eval(`__brief.card.setState('playing')`); }
      }
      await show('end', { which: 'noPeople' });
      for (const act of ['replay', 'add']) { await page.eval('__brief.calls.length = 0'); await press(vp, btn(act)); await sleep(40); assert.equal(await page.eval('__brief.calls.at(-1)'), act, `${label}: ${act} click fires ${act}`); }
      await press(vp, btn('stay')); await sleep(60);
      assert.equal(await page.eval('__brief.calls.at(-1)'), 'stay', `${label}: Explore from here fires onStay`);
      // focus returns to the pill on close (the page's onClose destroys the card, as the wiring does)
      await page.eval('__brief.open(); __brief.show("home")'); await sleep(60);
      assert.equal((await m()).active, 'Pause', `${label}: reopened with focus on Pause`);
      await press(vp, btn('close')); await sleep(80);
      assert.equal(await page.eval('__brief.calls.at(-1)'), 'close', `${label}: close click fires onClose`);
      assert.equal(await page.eval(`document.activeElement && document.activeElement.id`), 'brief-pill', `${label}: focus returns to the pill after close`);
      assert.equal(await page.eval(`document.getElementById('brief-card')`), null, `${label}: destroy removes the card`);

      // ---- the pill
      const pillM = () => page.eval(`(() => { const p = document.getElementById('brief-pill'); const r = p.getBoundingClientRect(), st = document.getElementById('stage').getBoundingClientRect(), cs = getComputedStyle(p);
        return { tag: p.tagName, text: p.textContent.trim(), w: r.width, h: r.height, stageW: st.width, disabled: p.disabled, size: parseFloat(cs.fontSize), clipW: p.scrollWidth - p.clientWidth, clipH: p.scrollHeight - p.clientHeight }; })()`);
      let p = await pillM();
      assert.equal(p.tag, 'BUTTON', `${label}: pill is a button`); assert.equal(p.text, 'Play the briefing', `${label}: pill text`);
      assert.ok(p.h >= (vp.phone ? 44 : 32), `${label}: pill ${p.h} px high`);
      await page.eval(`__brief.pill.set({ text: 'Updated Thursday at 4:10 pm with a longer line of words than any phone pill will usually need to carry', isNew: true, inert: false })`); await sleep(40);
      p = await pillM();
      assert.ok(p.text.startsWith('New'), `${label}: a new briefing's pill starts with the word New (${p.text.slice(0, 20)})`);
      assert.ok(p.w <= p.stageW - 24 + 0.5, `${label}: pill ${p.w} px within the stage ${p.stageW} less 24`);
      assert.ok(p.clipW <= 0 && p.clipH <= 0, `${label}: the long pill's text is not clipped`);
      assert.ok(p.h >= (vp.phone ? 44 : 32) && p.size >= 12);
      // under the week on a 320 and a 360 px phone, with the previous day's wording: "New" stays with its phrase, a word's space before it
      for (const vw of [320, 360]) {
        const g = await page.eval(`(async () => { const p = document.getElementById('brief-pill'), home = p.parentElement, slot = document.createElement('div'); slot.className = 'play-slot'; slot.style.cssText = 'position:absolute;left:16px;top:120px;width:${vw - 32}px'; document.getElementById('stage').append(slot); slot.append(p);
          __brief.pill.set({ text: 'briefing · updated Sun 11:30 AM', isNew: true, inert: false }); await new Promise((r) => requestAnimationFrame(r));
          const word = (w) => { const k = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); for (let n = k.nextNode(); n; n = k.nextNode()) { const i = n.nodeValue.indexOf(w); if (i < 0) continue; const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + w.length); const b = r.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, rows: r.getClientRects().length }; } };
          const o = { a: word('New'), b: word('briefing'), c: word('updated Sun 11:30 AM'), box: p.getBoundingClientRect().toJSON(), text: p.textContent }; home.append(p); slot.remove(); return o; })()`);
        assert.ok(Math.abs(g.a.t - g.b.t) < 1.5 && g.b.l - g.a.r >= 2 && g.b.l - g.a.r <= 8, `${label}: at ${vw} px "New" stands right before "briefing" (${JSON.stringify(g)})`);
        assert.ok(g.c.rows === 1 && [g.a, g.b, g.c].every((r) => r.l >= g.box.left + 4 && r.r <= g.box.right - 4 && r.t >= g.box.top && r.b <= g.box.bottom), `${label}: at ${vw} px the day and hour stay on one line inside the button (${JSON.stringify(g)})`);
      }
      await page.eval(`__brief.pill.set({ text: 'Play the briefing', isNew: false, inert: true })`); await sleep(30);
      assert.ok((await pillM()).disabled, `${label}: inert disables the pill`);
      await page.eval(`__brief.pill.set({ text: 'Play the briefing', isNew: false, inert: false })`); await sleep(30);
      await page.eval('__brief.calls.length = 0'); await press(vp, '#brief-pill'); await sleep(40);
      assert.equal(await page.eval('__brief.calls.at(-1)'), 'open', `${label}: the pill click fires onOpen`);
      const pc = await page.eval(`(() => { const p = document.getElementById('brief-pill'), cs = getComputedStyle(p), pr = (s) => s.match(/[\\d.]+/g).map(Number); return { fg: cs.color, bg: cs.backgroundColor }; })()`);
      assert.ok(pc.fg !== pc.bg, `${label}: pill text differs from its ground`);
    }
  }

  // ---- reduced motion: no transition or animation anywhere on the card (the tour emulates it too)
  await page.setViewport(390, 844, 1);
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await page.goto(baseUrl + 'css/tokens.css');
  await page.eval(`(() => { document.open(); document.write(${JSON.stringify(PAGE)}); document.close(); })()`);
  await page.waitFor('window.__briefReady === true', { timeout: 15000 });
  await page.eval(`__brief.show('home', { move: true }); __brief.show('title', { move: true })`); await sleep(20);
  assert.equal(await page.eval(`document.getElementById('brief-card').getAnimations({ subtree: true }).length`), 0, 'reduced motion: a new height is there at once');
  await sleep(60);
  const rm = (await page.eval(MEASURE)).anims;
  assert.ok(rm.every((a) => a.t.split(',').every((x) => parseFloat(x) === 0) && (a.a === 'none')), `reduced motion: card transition-duration 0s and no animation (${JSON.stringify(rm.find((a) => !a.t.split(',').every((x) => parseFloat(x) === 0) || a.a !== 'none'))})`);
  // and with motion allowed, the card does animate somewhere (the check can fail on the other side)
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await page.eval(`(() => { document.open(); document.write(${JSON.stringify(PAGE)}); document.close(); })()`);
  await page.waitFor('window.__briefReady === true', { timeout: 15000 });
  await page.eval(`__brief.show('home')`); await sleep(80);
  const mv = (await page.eval(MEASURE)).anims;
  assert.ok(mv.some((a) => a.t.split(',').some((x) => parseFloat(x) > 0) || a.a !== 'none'), 'with motion allowed the card does use a transition or animation');
  { const errs = page.errors().map((e) => e.text); assert.deepEqual(errs, [], 'no console errors: ' + errs.join(' | ').slice(0, 300)); }
}
