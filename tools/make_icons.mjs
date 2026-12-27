// Rasterise the app icon. Usage: node tools/make_icons.mjs
// Reads site/icons/icon.svg (the home-screen icon, 1024 viewBox, full bleed, the mark inside the maskable circle of radius
// 410) and site/icons/favicon.svg (the tab icon, drawn for 16 and 32 px), and writes the PNGs the page and
// site/app-manifest.json name: apple-touch-icon.png (180), icon-192.png, icon-512.png, icon-maskable-512.png and
// favicon-32.png, all in site/icons/. Drawn by the same headless Chromium the site tests use (tests/site/lib/chrome.mjs).
// Rerun after any change to either SVG and commit the PNGs with it: tests/site/unit/n26.icons.test.mjs checks the sizes,
// and the site check S-ICONS fails when a PNG no longer matches its SVG as drawn now (ICON_SOURCES below).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser, killAll } from '../tests/site/lib/cdp.mjs';

const ICONS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site', 'icons');
/** Each PNG: its source SVG and its size in px. */
export const ICON_SOURCES = {
  'apple-touch-icon.png': ['icon.svg', 180],
  'icon-192.png': ['icon.svg', 192],
  'icon-512.png': ['icon.svg', 512],
  'icon-maskable-512.png': ['icon.svg', 512],
  'favicon-32.png': ['favicon.svg', 32],
};

/** PNG bytes for `svgText` drawn at `size` x `size` in `page` (a tests/site/lib/cdp.mjs Page). */
export async function rasterise(page, svgText, size) {
  const url = 'data:image/svg+xml;base64,' + Buffer.from(svgText).toString('base64');
  const png = await page.eval(`(async () => {
    const img = new Image(); img.src = ${JSON.stringify(url)}; await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = ${size};
    c.getContext('2d').drawImage(img, 0, 0, ${size}, ${size});
    return c.toDataURL('image/png').split(',')[1];
  })()`);
  return Buffer.from(png, 'base64');
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  // an interrupted run stops its headless Chrome too (it is spawned detached; 'exit' handlers do not run on a signal)
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { killAll(); process.exit(130); });
  const browser = await Browser.launch({});
  try {
    const page = await browser.newPage();
    for (const [out, [src, size]] of Object.entries(ICON_SOURCES)) {
      const bytes = await rasterise(page, fs.readFileSync(path.join(ICONS, src), 'utf8'), size);
      fs.writeFileSync(path.join(ICONS, out), bytes);
      console.log(`site/icons/${out}  ${size}x${size}  ${bytes.length} B  from ${src}`);
    }
  } finally { await browser.close(); }
}
