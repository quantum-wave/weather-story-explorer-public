// The tab icon: a small globe in today's pressure-pattern colours (z500 anomaly, the field of the map's default fill, in the stronger reference colours, which survive
// 16 px better than the soft ones), with no contour
// lines or coastlines, which do not survive 16 px. Drawn from the loaded forecast, so it is "today" only while the run
// covers the present hour; otherwise the globe stays plain rather than showing another day's weather as today's.
import { toGrid, bilinear } from '../data/grid.js';
import { bandRGBA } from '../render/palette.js';

export const ICON_PX = 64;
/** The point of the globe facing the viewer: the North Pacific and North America, where the app's stories come from. */
export const ICON_CENTER = [-130, 35];
const PLAIN = [104, 118, 134]; // the unshaded +-2 dam gap, no data, and the whole globe when there is no current forecast
const COVER_H = 168; // beyond day 7 the map shows the ensemble mean, which this single-run read does not
const RAD = Math.PI / 180;

/**
 * RGBA pixels (size * size) of an orthographic globe centred on `center` [lon, lat]. `valueAt(lon, lat)` gives the
 * anomaly in dam (NaN for none). Outside the disc is transparent; the rim is anti-aliased and slightly shaded.
 */
export function globePixels(size, center, valueAt) {
  const out = new Uint8ClampedArray(size * size * 4);
  const R = size / 2, lat0 = center[1] * RAD, s0 = Math.sin(lat0), c0 = Math.cos(lat0);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = (px + 0.5 - R) / R, y = (R - py - 0.5) / R, r = Math.hypot(x, y);
      const alpha = Math.max(0, Math.min(1, (1 - r) * R + 0.5));
      if (!alpha) continue;
      const k = r > 1 ? 1 / r : 1, ux = x * k, uy = y * k, z = Math.sqrt(Math.max(0, 1 - ux * ux - uy * uy));
      const lat = Math.asin(Math.max(-1, Math.min(1, z * s0 + uy * c0))) / RAD;
      const lon = center[0] + Math.atan2(ux, z * c0 - uy * s0) / RAD;
      const [cr, cg, cb, a] = bandRGBA('z500a', valueAt(((lon + 540) % 360) - 180, lat), 'paper', 'reference');
      const rgb = a ? [cr, cg, cb] : PLAIN;
      const shade = 0.62 + 0.38 * Math.sqrt(z), o = (py * size + px) * 4;
      out[o] = rgb[0] * shade; out[o + 1] = rgb[1] * shade; out[o + 2] = rgb[2] * shade; out[o + 3] = 255 * alpha;
    }
  }
  return out;
}

/** The present forecast hour of the loaded run, or null when the run does not cover it. */
export function currentHour(data, nowMs) {
  const steps = data.fieldSteps('z500a');
  if (!steps.length) return null;
  const t = (nowMs - data.validTime(0).getTime()) / 3600e3;
  return t >= steps[0] && t <= Math.min(steps[steps.length - 1], COVER_H) ? t : null;
}

const slots = new Map(); // this module's own blend buffer: the map's frames are never overwritten

/** (lon, lat) -> anomaly in dam at the present hour; every point NaN when there is no current frame. */
export async function nowSampler(data, nowMs) {
  const none = () => NaN;
  const dom = data.getManifest()?.domains?.g1;
  const t = dom ? currentHour(data, nowMs) : null;
  if (t === null) return none;
  await data.ensure('z500a', 'g1', t, { quiet: true });
  const frame = data.storedFieldAt('z500a', 'g1', t, slots);
  if (!frame) return none;
  const toDam = data.getManifest().fields.z500a.units === 'dam' ? 1 : 0.1;
  return (lon, lat) => { const g = toGrid(dom, lon, lat); return g ? bilinear(frame, dom, g[0], g[1], NaN) * toDam : NaN; };
}

/** Draws the icon for `nowMs` and puts it on the tab. Resolves to the PNG data URL. */
export async function drawFavicon(data, nowMs = Date.now()) {
  let valueAt;
  try { valueAt = await nowSampler(data, nowMs); } catch (e) { console.warn('favicon', e?.message || e); valueAt = () => NaN; }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ICON_PX;
  canvas.getContext('2d').putImageData(new ImageData(globePixels(ICON_PX, ICON_CENTER, valueAt), ICON_PX, ICON_PX), 0, 0);
  const url = canvas.toDataURL('image/png');
  const old = document.querySelector('link[rel="icon"]');
  if (old?.href !== url) {
    // a new element, not a new href: some browsers keep the first icon of a link they have already read
    const link = document.createElement('link');
    link.rel = 'icon'; link.type = 'image/png'; link.href = url;
    old?.remove();
    document.head.append(link);
  }
  return url;
}

/** Draws now, then again each hour and when the tab is shown again (a tab left open overnight moves on with the day). */
export async function mountFavicon(data) {
  await drawFavicon(data);
  setInterval(() => drawFavicon(data), 3600e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) drawFavicon(data); });
}
