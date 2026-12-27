// Self-test of the tour runner and the layout assertions (W1-01 tests; spec 14.1 rule 2 and 14.3 "known-positive").
// node tests/visual/lib/selftest.mjs
// Proves, on small synthetic pages, that: each of the five assertions fires on its known-positive and stays quiet on a clean page;
// a legend shifted 40 px over the timeline fails assertion 1 AND exceeds the pixel-diff tolerance; an ungated stop reports without
// failing the run; a stop that throws fails the run; and the contact sheet is one self-contained file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser } from '../../site/lib/cdp.mjs';
import { artifactsDir } from '../../site/lib/artifacts.mjs';
import { runLayoutAssertions } from './layout-assert.mjs';
import { runTour, loadStops, ALWAYS_OVER } from './tour.mjs';
import briefCard from '../stops/60-brief-card.mjs';
import { PROBE, staticProblems, coverageProblems, REQUIRED_STOPS, REQUIRED_TAGS } from './coverage.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} visual selftest: ${name}${ok ? '' : '  ' + extra}`); if (!ok) failed++; };
const data = (body, css = '') => 'data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><style>body{margin:0;font:16px/20px system-ui;background:#fff;color:#111}${css}</style>${body}`);

// two absolutely placed texts on one line, the second `gap` px after the first (measured in the page, so the font does not matter)
const labels = (gap) => data(`<span id=a style="position:absolute;left:20px;top:40px;white-space:nowrap">Mon 23</span><span id=b style="position:absolute;top:40px;white-space:nowrap">Wed 25</span><script>const ra=document.getElementById('a').getBoundingClientRect();document.getElementById('b').style.left=(ra.right+${gap})+'px'</script>`);
// a nowrap text in an overflow:hidden box that is `room` px wider than the text
const nowrapIn = (room) => data(`<div id=c style="overflow:hidden;white-space:nowrap;display:inline-block">A line that cannot rewrap</div><script>const c=document.getElementById('c');const r=document.createRange();r.selectNodeContents(c);c.style.width=(r.getBoundingClientRect().width+${room})+'px'</script>`);

// the phone sheet's top row: a name of some length, the handle's box over the whole row and its words at the end; `down` moves the handle over the sentence
const sheetRow = (name, down = 0) => data(`<div class=lead-head style="position:absolute;left:16px;top:12px;height:44px;line-height:44px;white-space:nowrap"><h2 class=lead-names style="margin:0;font:inherit"><span>${name}</span></h2></div><p id=say style="position:absolute;left:16px;top:64px;margin:0">Rain through Tuesday</p>
  <button id=sheet-handle type=button style="position:absolute;left:0;top:${down}px;width:390px;height:${50}px;background:none;border:0;padding:0"><span class=sh-label style="position:absolute;right:16px;top:24px">Show more</span></button>`);
// the Briefing card's two sentences, their boxes 12 px into each other, at a type step
const linesAt = (step) => data(`<section data-type=${step}><p class=brief-line id=l1 style="position:absolute;left:20px;top:40px;margin:0">The first sentence of the card</p><p class=brief-line id=l2 style="position:absolute;left:20px;top:48px;margin:0">The second, 12 px into it</p></section>`);

const CASES = [
  // [name, html, opts, expected failing assertions, text the first offender must mention]
  ['a clean page has no offenders', data(`<h1 style="font-size:24px">Title</h1><button style="width:48px;height:48px">A</button><p>Plain text that wraps normally in its box.</p><div id=sc style="width:100px;overflow-x:auto;white-space:nowrap"><span style="display:inline-block;width:300px">scrolls</span></div>`), { phone: true, scrollers: ['#sc'] }, []],
  ['1 overlap: two texts that intersect', data(`<p id=a style="position:absolute;left:20px;top:40px;margin:0">First line of text</p><p id=b style="position:absolute;left:30px;top:44px;margin:0">Second line over it</p>`), {}, [1], '#a'],
  ...[0, 2, 3].map((gap) => [`1 overlap (4 px slack): two labels ${gap} px apart on one line fail`, labels(gap), {}, [1], '#a']),
  ['1 overlap (4 px slack): labels 1 px apart horizontally but on different lines (a corner, 11 px lower) are not one line and pass', data(`<span id=a style="position:absolute;left:20px;top:40px;white-space:nowrap;line-height:16px">0</span><span id=b style="position:absolute;top:51px;white-space:nowrap;line-height:16px">0</span><script>const ra=document.getElementById('a').getBoundingClientRect();document.getElementById('b').style.left=(ra.right+1)+'px'</script>`), {}, []],
  ['1 overlap (4 px slack): two labels 5 px apart on one line pass', labels(5), {}, []],
  ['1 overlap (4 px slack): inline words in one HTML block do not collide, they wrap', data(`<p style="margin:0"><b id=a>Bold</b>word <i id=b>italic</i></p>`), {}, []],
  ['1 overlap (4 px slack): an allowOverlap pair is exempt from the slack too', labels(0), { allowOverlap: [['#a', '#b']] }, []],
  ['4 clipped (4 px slack): nowrap text 2 px inside the edge that clips it fails', nowrapIn(2), {}, [4], '#c'],
  ['4 clipped (4 px slack): nowrap text 8 px inside the edge that clips it passes', nowrapIn(8), {}, []],
  ['1 overlap: a declared allowOverlap pair is not flagged', data(`<p id=a style="position:absolute;left:20px;top:40px;margin:0">First line of text</p><p id=b style="position:absolute;left:30px;top:44px;margin:0">Second line over it</p>`), { allowOverlap: [['#a', '#b']] }, []],
  ['1 overlap, the sheet handle: its box over a short name passes', sheetRow('San Francisco'), { allowOverlap: ALWAYS_OVER }, []],
  ['1 overlap, the sheet handle: "Show more" over a long name is reported', sheetRow('Llanfairpwllgwyngyll and the villages by the strait'), { allowOverlap: ALWAYS_OVER }, [1], 'lead-names'],
  ['1 overlap, the sheet handle: its box over the sentence is reported', sheetRow('San Francisco', 30), { allowOverlap: ALWAYS_OVER }, [1], '#say'],
  ['1 overlap, the Briefing card: two sentences 12 px into each other at type step 5 are reported', linesAt(5), { allowOverlap: briefCard.allowOverlap }, [1], '#l1'],
  ['1 overlap, the Briefing card: at type step 6 they run on as one paragraph and pass', linesAt(6), { allowOverlap: briefCard.allowOverlap }, []],
  ['1 overlap: a button containing its text is not flagged', data(`<button style="width:120px;height:44px">Contained label</button>`), {}, []],
  ['2 hscroll: scrollWidth beyond clientWidth', data(`<div id=sc style="width:100px;overflow-x:auto;white-space:nowrap"><span style="display:inline-block;width:300px">x</span></div>`), {}, [2], '#sc'],
  ['2 hscroll: a declared scroller is not flagged', data(`<div id=sc style="width:100px;overflow-x:auto;white-space:nowrap"><span style="display:inline-block;width:300px">x</span></div>`), { scrollers: ['#sc'] }, []],
  ['3 textsize: text at 10 px', data(`<span id=s style="font-size:10px">tiny text</span>`), {}, [3], '#s'],
  ['3 textsize: text at 12 px passes', data(`<span style="font-size:12px">twelve px text</span>`), {}, []],
  ['3 textsize: 12-unit SVG text in a viewBox shrunk to half size renders at 6 px', data(`<svg id=sv viewBox="0 0 400 40" width="200" style="display:block"><text id=st x="4" y="24" font-size="12">shrunk label</text></svg>`), {}, [3], '#st'],
  ['3 textsize: 12-unit SVG text in a viewBox drawn at full size passes', data(`<svg viewBox="0 0 400 40" width="400" style="display:block"><text x="4" y="24" font-size="12">full size label</text></svg>`), {}, []],
  ['3 textsize: 14 px text under transform:scale(.5) renders at 7 px', data(`<div style="transform:scale(.5);transform-origin:0 0"><p id=tp style="margin:0;font-size:14px">scaled down</p></div>`), {}, [3], '#tp'],
  ['3 textsize: 14 px text under transform:scale(1) passes', data(`<div style="transform:scale(1)"><p style="margin:0;font-size:14px">not scaled</p></div>`), {}, []],
  ['4 clipped: text taller than its overflow:hidden box', data(`<div id=c style="width:100px;height:20px;overflow:hidden">A long line that wraps onto several lines and does not fit</div>`), {}, [4], '#c'],
  ['2+4: text wider than its overflow:hidden box is both a scroll overflow and clipped', data(`<div id=c style="width:50px;height:24px;overflow:hidden;white-space:nowrap">A long line that does not fit</div>`), {}, [2, 4], '#c'],
  ['4 clipped: a deliberate ellipsis is not flagged', data(`<div style="width:50px;height:24px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">A long line that does not fit</div>`), {}, []],
  ['4 clipped: scrolled-out text in a scroller is not flagged', data(`<div style="width:200px;height:40px;overflow:hidden"><div style="height:40px;overflow-y:auto"><p style="margin:0;height:100px">first</p><p style="margin:0">second</p></div></div>`), {}, []],
  ['5 target: a 30 px button on the phone', data(`<button id=t style="width:30px;height:30px">x</button>`), { phone: true }, [5], '#t'],
  ['5 target: a listed allowTarget control is not an offender, an unlisted one still is', data(`<button id=ok style="width:30px;height:30px">x</button><button id=t style="width:30px;height:30px">y</button>`), { phone: true, allowTarget: ['#ok'] }, [5], '#t'],
  ['5 target: allowTarget alone clears the stop', data(`<button id=ok style="width:30px;height:30px">x</button>`), { phone: true, allowTarget: ['#ok'] }, []],
  ['5 target: the same button on the desktop is fine', data(`<button style="width:30px;height:30px">x</button>`), { phone: false }, []],
  ['visually hidden text is not judged', data(`<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);font-size:8px">screen reader text that is long</span><p>ok</p>`), {}, []],
  ['an open modal scopes the check to its own content', data(`<p id=a style="position:absolute;left:20px;top:40px;margin:0">under one</p><p id=b style="position:absolute;left:30px;top:44px;margin:0">under two</p><div role=dialog aria-modal=true style="position:fixed;left:0;right:0;bottom:0;height:300px;background:#eee"><button style="width:60px;height:44px">OK</button></div>`), {}, []],
];

async function layoutCases() {
  const b = await Browser.launch({ baseUrl: 'http://127.0.0.1:1/' });
  try {
    for (const [name, url, opts, want, mention] of CASES) {
      const page = await b.newPage();
      try {
        await page.setViewport(opts.phone ? 390 : 800, opts.phone ? 844 : 600, 1);
        await page.goto(url);
        const r = await runLayoutAssertions(page, opts);
        const got = r.failing.join(',');
        const hit = !mention || r.offenders.some((o) => o.a.sel.includes(mention) || (o.b && o.b.sel.includes(mention)));
        check(name, got === want.join(',') && hit, `wanted [${want}] got [${got}]${hit ? '' : ' without ' + mention}: ${JSON.stringify(r.offenders).slice(0, 240)}`);
      } finally { await page.close(); }
    }
  } finally { await b.close(); }
}

async function tourCases() {
  const base = path.join(artifactsDir(), 'visual-selftest');
  fs.rmSync(base, { recursive: true, force: true });
  const common = { stopsDir: path.join(here, 'selftest-stops'), baselineDir: path.join(base, 'baselines'), log: () => {} };
  // 1. unshifted run, saved as the baseline
  process.env.WSE_SELFTEST_SHIFT = '0';
  const r0 = await runTour({ ...common, only: ['00-legend-shift'], out: path.join(base, 'o0'), saveBaseline: true, gatePixels: true });
  check('the unshifted stop passes its gate and saves a baseline', r0.ok && r0.frames.length === 2 && r0.frames.every((f) => f.layout.offenders.length === 0), JSON.stringify(r0.problems));
  check('the first run says "no baseline yet" on the contact sheet', /no baseline yet/.test(fs.readFileSync(r0.sheet, 'utf8')));
  // 2. the same page again matches its baseline
  const r1 = await runTour({ ...common, only: ['00-legend-shift'], out: path.join(base, 'o1'), gatePixels: true });
  check('an unchanged stop is inside the diff tolerance', r1.ok && r1.frames.every((f) => f.diff && !f.diff.exceeds && f.diff.changedFraction === 0), JSON.stringify(r1.frames.map((f) => f.diff && f.diff.changedFraction)));
  // 3. the known positive: legend shifted 40 px over the timeline
  process.env.WSE_SELFTEST_SHIFT = '1';
  const r2 = await runTour({ ...common, only: ['00-legend-shift'], out: path.join(base, 'o2'), gatePixels: true });
  const pairs = r2.frames.map((f) => f.layout.offenders.filter((o) => o.assertion === 1 && [o.a.sel, o.b.sel].some((s) => s.includes('#legend')) && [o.a.sel, o.b.sel].some((s) => s.includes('#timeline'))).length);
  check('a legend shifted 40 px over the timeline FAILS the run', r2.ok === false);
  check('... with assertion 1 reporting a legend/timeline element pair at both sizes', pairs.length === 2 && pairs.every((n) => n > 0), `pairs per size: ${pairs}`);
  check('... and the pixel diff exceeds its tolerance at both sizes', r2.frames.length === 2 && r2.frames.every((f) => f.diff && f.diff.exceeds), JSON.stringify(r2.frames.map((f) => f.diff && f.diff.changedFraction)));
  const sheet = fs.readFileSync(r2.sheet, 'utf8');
  check('the contact sheet is one self-contained file with baseline, new and diff images and the platform', !/(src|href)=["']https?:/.test(sheet) && (sheet.match(/<img src="data:image\/jpeg/g) || []).length >= 6 && /Platform:/.test(sheet) && /over tolerance/.test(sheet), `imgs ${(sheet.match(/<img /g) || []).length}`);
  check('the diff PNG and new PNG are written under the output folder', fs.existsSync(path.join(base, 'o2', 'diff', '00-legend-shift--phone.png')) && fs.existsSync(path.join(base, 'o2', 'new', '00-legend-shift--desktop.png')));
  // 4. pixel diffs are reported, not gated, unless asked
  const r3 = await runTour({ ...common, only: ['00-legend-shift'], out: path.join(base, 'o3'), gatePixels: false });
  check('without --gate-pixels the diff is reported but only the layout assertion fails the run', r3.ok === false && r3.problems.every((p) => /layout offender/.test(p)), JSON.stringify(r3.problems));
  // 5. an ungated stop reports without failing; a throwing stop fails
  const r4 = await runTour({ ...common, only: ['01-known-fail'], out: path.join(base, 'o4') });
  check('an ungated stop with offenders still passes the run and is listed as a known failure', r4.ok && r4.frames[0].layout.failing.join() === '1' && /known fail/.test(fs.readFileSync(r4.sheet, 'utf8')));
  const r5 = await runTour({ ...common, only: ['02-throws'], out: path.join(base, 'o5') });
  check('a stop that throws fails the run even when not gated', r5.ok === false && /failed to run/.test(r5.problems.join()), JSON.stringify(r5.problems));
  // 6. the mvpFails cross-check reaches the sheet and report.json, per stop (not per frame)
  const r6 = await runTour({ ...common, only: ['03-stale-mvp', '01-known-fail'], out: path.join(base, 'o6') });
  const stale = r6.frames.filter((f) => f.stop === '03-stale-mvp'), fine = r6.frames.filter((f) => f.stop === '01-known-fail');
  const want = 'not in mvpFails: 1; listed but passing: 2,5';
  const rep = JSON.parse(fs.readFileSync(path.join(base, 'o6', 'report.json'), 'utf8'));
  const sh6 = fs.readFileSync(r6.sheet, 'utf8');
  check('a stale mvpFails list is noted on every frame of its stop, as a per-stop union', stale.length === 2 && stale.every((f) => f.note === want), JSON.stringify(stale.map((f) => f.note)));
  check('... the note is on the contact sheet and in report.json', sh6.includes(want) && rep.frames.filter((f) => f.stop === '03-stale-mvp').every((f) => f.note === want), `sheet ${sh6.includes(want)}`);
  check('a correct mvpFails list gets no note', fine.length === 1 && !fine[0].note && rep.frames.filter((f) => f.stop === '01-known-fail').every((f) => f.note === ''), JSON.stringify(fine.map((f) => f.note)));
  delete process.env.WSE_SELFTEST_SHIFT;
  fs.rmSync(base, { recursive: true, force: true });
}


// W5-03: the completeness gate proves it can fail. Pure cases on the two functions, a probe case in a real page, then the real tree.
async function completenessCases() {
  const stop = (id, o = {}) => ({ id, owner: 'T', gate: true, viewports: ['phone', 'desktop'], ...o });
  const req = ['a', 'b'];
  check('completeness: gated stops that are all present pass', staticProblems([stop('a'), stop('b')], req).length === 0, JSON.stringify(staticProblems([stop('a'), stop('b')], req)));
  const ungated = staticProblems([stop('a'), stop('b', { gate: false, mvpReason: 'x' })], req);
  check('completeness: an ungated stop fails it, naming the stop', ungated.length === 1 && /stop b is not gated/.test(ungated[0]), JSON.stringify(ungated));
  const removed = staticProblems([stop('a')], req);
  check('completeness: a removed stop fails it, naming the stop', removed.length === 1 && /stop b is required but is not in the tour/.test(removed[0]), JSON.stringify(removed));
  const extra = staticProblems([stop('a'), stop('b'), stop('c')], req);
  check('completeness: a stop missing from REQUIRED_STOPS fails it (so it cannot be dropped silently later)', extra.length === 1 && /stop c is not in REQUIRED_STOPS/.test(extra[0]), JSON.stringify(extra));
  const oneSize = staticProblems([stop('a'), stop('b', { viewports: ['phone'] })], req);
  check('completeness: a stop that skips the desktop without a reason fails it', oneSize.length === 1 && /does not run at desktop/.test(oneSize[0]), JSON.stringify(oneSize));
  const need = [{ tag: 'view:np', viewports: ['phone', 'desktop'] }, { tag: 'sheet:half', viewports: ['phone'] }];
  const fr = (viewport, tags, o = {}) => ({ gate: true, viewport, tags, ...o });
  const full = [fr('phone', ['view:np', 'sheet:half']), fr('desktop', ['view:np'])];
  check('coverage: every tag seen where it is asked for passes', coverageProblems(full, need).length === 0, JSON.stringify(coverageProblems(full, need)));
  const noDesk = coverageProblems([fr('phone', ['view:np', 'sheet:half'])], need);
  check('coverage: a tag unseen at one size fails it, naming the tag and the size', noDesk.length === 1 && /"view:np" at desktop/.test(noDesk[0]), JSON.stringify(noDesk));
  const noSheet = coverageProblems([fr('phone', ['view:np']), fr('desktop', ['view:np', 'sheet:half'])], need);
  check('coverage: a tag seen only at a size that is not asked for does not count', noSheet.length === 1 && /"sheet:half" at phone/.test(noSheet[0]), JSON.stringify(noSheet));
  const ungatedFrame = coverageProblems([fr('phone', ['view:np', 'sheet:half']), fr('desktop', ['view:np'], { gate: false })], need);
  check('coverage: an ungated frame does not count', ungatedFrame.length === 1 && /"view:np" at desktop/.test(ungatedFrame[0]), JSON.stringify(ungatedFrame));
  const errFrame = coverageProblems([fr('phone', ['view:np', 'sheet:half']), fr('desktop', ['view:np'], { error: 'boom' })], need);
  check('coverage: a frame from a stop that failed to run does not count', errFrame.length === 1, JSON.stringify(errFrame));
  check('coverage: the required list names both themes, both grounds, every view and every lens at both sizes', ['theme:dark', 'theme:light', 'ground:paper', 'ground:night', 'view:np', 'view:wm', 'lens:z', 'lens:c', 'look:dark+night'].every((t) => ['phone', 'desktop'].every((v) => REQUIRED_TAGS.some((r) => r.tag === t && r.viewports.includes(v)))));
  // the probe reads the page, not the stop: the store says lens j, the legend on screen says z, and the probe reports z
  const b = await Browser.launch({ baseUrl: 'http://127.0.0.1:1/' });
  try {
    const page = await b.newPage();
    await page.goto(data(`<div id=map-legend data-lens=z data-ground=night></div><div id=app></div><script>window.__wse={store:{get:()=>({view:'gl',lens:'j',sheet:'half',ground:'paper',expanded:true})}};document.documentElement.dataset.theme='dark'</script>`));
    const t = await page.eval(PROBE);
    check('probe: the tags come from what the page shows (legend lens and ground beat the store)', t.includes('lens:z') && !t.includes('lens:j') && t.includes('ground:night') && t.includes('look:dark+night') && t.includes('view:gl') && t.includes('sheet:half') && t.includes('layout:expanded'), JSON.stringify(t));
  } finally { await b.close(); }
  // the real tree: every stop on disk is gated and present
  const real = staticProblems(await loadStops(path.join(here, '..', 'stops')));
  check('the tour as it stands: every stop is gated, present, listed and runs at both sizes', real.length === 0, JSON.stringify(real));
  check('REQUIRED_STOPS has no duplicates', new Set(REQUIRED_STOPS).size === REQUIRED_STOPS.length);
}

try { await completenessCases(); await layoutCases(); await tourCases(); } catch (e) { console.log('FAIL visual selftest: crashed: ' + (e?.stack || e)); failed++; }
console.log(failed ? `VISUAL SELFTEST: ${failed} failed` : 'VISUAL SELFTEST: all passed');
process.exit(failed ? 1 : 0);
