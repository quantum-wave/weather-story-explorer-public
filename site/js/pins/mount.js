// One call wires the pins UI into the shell (WP4 calls this from main.js):
//
//   import { mountPins } from './pins/mount.js';
//   const ui = mountPins({ canvas, renderer, quickAddEl, panelEl });
//
// - the map overlay (dots, trips, home) is added to the renderer and redrawn when pins change;
// - press and hold on the map adds a place; a tap on a dot focuses it (store.focus + 'pin:focus');
// - quickAddEl gets the Add box, panelEl the backup / copy all / CSV cards. Both optional.
// Everything returns a handle with destroy().
import { bus } from '../state.js';
import { pins as defaultPins } from './index.js';
import { pinOverlay } from './overlay.js';
import { attachMapHold } from './maphold.js';
import { mountQuickAdd } from './quickadd-ui.js';
import * as annotate from '../render/annotate.js';
import { mountPinsPanel } from './panel.js';
import { openEditSheet } from './edit.js';
import { openAddSheet } from './addsheet.js';
import { ensureStyles } from './dom.js';

/** The boxes of the date stamp and the sample label in map px, read at most five times a second (they change words, they do not travel): no pin's name goes under them. */
const wordBoxes = (canvas) => { let at = -1e9, boxes = []; return () => {
  if (performance.now() - at < 200 || !canvas) return boxes;
  at = performance.now(); boxes = [];
  const c = canvas.getBoundingClientRect();
  for (const el of document.querySelectorAll('.map-stamp:not([data-yield]) > *, .wse-sample-chip:not([hidden])')) {
    const r = el.getBoundingClientRect(); if (r.width && r.height) boxes.push({ x: r.left - c.left, y: r.top - c.top, w: r.width, h: r.height });
  }
  return boxes; }; };

const MOUNTED = Symbol.for('wse.pins.mounted');

export function mountPins({ canvas = null, renderer = null, quickAddEl = null, panelEl = null, pins = defaultPins } = {}) {
  ensureStyles();
  // The map part (overlay, hold, tap) is wired once per canvas; a second call only mounts the DOM pieces it is given.
  const mapDone = !!(canvas && canvas[MOUNTED]);
  const undo = [];
  const onEdit = (id) => openEditSheet(id, { pins });
  const onAdd = (o = {}) => openAddSheet({ pins, onEdit, ...o });
  let overlay = null;
  if (renderer && !mapDone) {
    overlay = pinOverlay(renderer, { pins, keepOut: wordBoxes(canvas) });
    renderer.addOverlay(overlay);
    undo.push(annotate.addKeepOut(overlay.boxes));
    undo.push(bus.on('pins:changed', () => { annotate.keepOutChanged(); renderer.draw?.(); }));
    if (canvas) { undo.push(attachMapHold(canvas, { renderer, overlay, pins, onEdit })); canvas[MOUNTED] = true; undo.push(() => { canvas[MOUNTED] = false; }); }
  }
  const qa = quickAddEl ? mountQuickAdd(quickAddEl, { pins, onEdit, openAdd: onAdd }) : null;
  const panel = panelEl ? mountPinsPanel(panelEl, { pins }) : null;
  return { overlay, quickAdd: qa, panel, openEditSheet: onEdit, openAddSheet: onAdd, destroy() { undo.forEach((f) => f()); qa?.destroy(); panel?.destroy(); } };
}

export { openEditSheet, openAddSheet, mountQuickAdd, mountPinsPanel, attachMapHold };
export { showToast, addedToast, removedToast, closeToast } from './toast.js';
export { mountCityPicker } from './picker.js';
