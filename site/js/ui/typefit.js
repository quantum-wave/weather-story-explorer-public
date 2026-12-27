// The type steps a longer sentence takes (home.css and brief.css, [data-type]): step 1 is the size the design is drawn at; each later
// step is smaller. fitType sets the first step at which `over` says the block has room, and the last one when none does.
export const TYPE_STEPS = 6;
export function fitType(el, over, steps = TYPE_STEPS) {
  for (let s = 1; s <= steps; s++) { el.dataset.type = String(s); if (!over()) return s; }
  return steps;
}
