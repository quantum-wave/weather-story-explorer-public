// The height the resting sheet's day columns may take, from the rows they show, never from the height they happen to have:
// 92 px on a recorded week; the confidence dots add 12, the highs and lows 36, a later zone's words 24 (2 for its rule alone).
export const PEEK_ROWS = 92;
/** `{ rows, more }`: the columns' height as drawn, and what the rows on show allow over PEEK_ROWS. */
export const peekRows = (page) => page.eval(`(() => { const c = document.getElementById('focus-card'), on = (q) => [...c.querySelectorAll(q)].some((e) => e.getClientRects().length > 0);
  return { rows: c.querySelector('.strip-frame').getBoundingClientRect().height,
    more: (on('.dt-sure') ? 12 : 0) + (on('.dt-temps') ? 36 : 0) + (!on('.dt-band') ? 0 : c.querySelector('.dt-bands-bare') ? 2 : 24) }; })()`);
/** The rounding of the zone rule's border. */
export const PEEK_ROWS_SLACK = 2.5;
