// S-ICONS: the tab keeps the fixed icon files after boot (nothing repaints it), and the manifest and every icon it names load
// in the browser at their stated sizes. Whether each PNG still matches its SVG is S-ICONS-FRESH (full tier, not deploy: a
// renderer difference between machines must never block a live-data deploy).

export const id = 'S-ICONS';
export const tier = 'deploy';
export const freshProfile = false;

export async function run({ page, baseUrl, assert }) {
  await page.goto(baseUrl);
  await page.waitFor('window.__wse?.storyReady === true', { timeout: 20000 });
  await page.eval('new Promise((r) => setTimeout(r, 500))');
  const r = await page.eval(`(async () => {
    const links = [...document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')].map((l) => ({ rel: l.rel, href: l.getAttribute('href') }));
    const man = await (await fetch(document.querySelector('link[rel="manifest"]').href)).json();
    const size = async (src) => { const i = new Image(); i.src = new URL(src, location.href).href; await i.decode(); return i.naturalWidth + 'x' + i.naturalHeight; };
    const icons = []; for (const i of man.icons) icons.push({ src: i.src, sizes: i.sizes, got: await size(i.src) });
    const touch = await size(document.querySelector('link[rel="apple-touch-icon"]').getAttribute('href'));
    return { links, icons, touch };
  })()`);
  assert.ok(r.links.every((l) => !l.href.startsWith('data:')), 'no painted (data:) tab icon after boot: ' + r.links.map((l) => l.href).join(', '));
  assert.deepEqual(r.links.filter((l) => l.rel === 'icon').map((l) => l.href).sort(), ['icons/favicon-32.png', 'icons/favicon.svg']);
  for (const i of r.icons) if (i.sizes !== 'any') assert.equal(i.got, i.sizes, `${i.src} loads at ${i.got}`);
  assert.equal(r.touch, '180x180', 'apple-touch-icon is 180 px');
}
