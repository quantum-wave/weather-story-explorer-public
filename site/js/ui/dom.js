// Tiny DOM helpers. User text only ever goes in through textContent or text nodes, never innerHTML.
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, String(v));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    e.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return e;
}
/** A sentence as nodes with every date ("Sun 22 Nov", "Mon 5") kept on one line; its text is unchanged. */
const DATED = /\b(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2}(?: (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))?|\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))\b/g;
/** The same text with its dates held together by no-break spaces: what a balanced sentence needs, since balancing ignores nowrap spans. */
export const heldDates = (text) => String(text ?? '').replace(DATED, (m) => m.replace(/ /g, '\u00a0'));
export function dated(text) {
  const out = document.createDocumentFragment(), t = String(text ?? '');
  let i = 0;
  for (const m of t.matchAll(DATED)) {
    if (m.index > i) out.append(t.slice(i, m.index));
    const s = document.createElement('span'); s.className = 'nowrap'; s.textContent = m[0]; out.append(s);
    i = m.index + m[0].length;
  }
  if (i < t.length) out.append(t.slice(i));
  return out;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

const NS = 'http://www.w3.org/2000/svg';
const PATHS = {
  share: ['M12 3v12', 'm7 8 5-5 5 5', 'M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6'],
  moon: ['M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5Z'],
  sun: ['M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M12 2v2', 'M12 20v2', 'm4.9 4.9 1.4 1.4', 'm17.7 17.7 1.4 1.4', 'M2 12h2', 'M20 12h2', 'm4.9 19.1 1.4-1.4', 'm17.7 6.3 1.4-1.4'],
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
};
export function icon(name) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  for (const d of PATHS[name] || []) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.appendChild(p); }
  return s;
}
