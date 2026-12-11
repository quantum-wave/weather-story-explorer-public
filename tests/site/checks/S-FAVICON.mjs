// S-FAVICON: the tab has a globe icon, coloured from the forecast when the run covers "now" and plain when it does not;
// drawing it leaves no "later days are loading" note behind.
export const id = 'S-FAVICON';

export async function run({ page, baseUrl, assert }) {
  await page.goto(baseUrl);
  await page.waitFor(`window.__wse?.storyReady && !!document.querySelector('link[rel="icon"]')`, { timeout: 20000 });
  const r = await page.eval(`(async () => {
    const { drawFavicon, currentHour } = await import('./js/ui/favicon.js');
    const data = window.__wse.data;
    const count = async (url) => {
      const img = new Image(); img.src = url; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let coloured = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 255 && Math.max(d[i], d[i+1], d[i+2]) - Math.min(d[i], d[i+1], d[i+2]) > 90) coloured++;
      return coloured;
    };
    // counts what the tab's link holds, so a redraw that never reaches the tab fails
    const colours = async (nowMs) => { await drawFavicon(data, nowMs); return count(document.querySelector('link[rel="icon"]').href); };
    // the icon as mounted at boot, before this check redraws it: coloured exactly when the run covers the present hour
    const current = currentHour(data, Date.now()) !== null;
    const boot = await count(document.querySelector('link[rel="icon"]').href);
    const covered = await colours(data.validTime(24).getTime());
    const stale = await colours(data.validTime(0).getTime() + 400 * 3600e3);
    return { current, boot, covered, stale, links: document.querySelectorAll('link[rel="icon"]').length, status: document.body.innerText.includes('later days are loading') };
  })()`);
  assert.equal(r.boot > 200, r.current, `boot icon: ${r.boot} coloured pixels, run covers now: ${r.current}`);
  assert.ok(r.covered > 200, `coloured pixels with a current run: ${r.covered}`);
  assert.equal(r.stale, 0, 'a run that does not cover now draws a plain globe');
  assert.equal(r.links, 1);
  assert.equal(r.status, false, 'no partial-data note');
}
