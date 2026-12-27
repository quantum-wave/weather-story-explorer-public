// Tour stop 10: the shell (W3-04, Josh points 4, 5, 14): the one-row header with its data chip, the Display menu (More on the phone)
// and the "About this data" popover. Opened by real taps and clicks; each state is one frame.
export default {
  id: '10-shell',
  owner: 'W3-04',
  gate: true,
  // the open menu and popover float over the chart and panel by design
  allowOverlap: [['#map', '*'], ['#display-menu', '#stage'], ['#display-menu', '#home'], ['#data-popover', '#stage'], ['#data-popover', '#home'], ['#data-popover', '#timeline'], ['#display-menu', '#timeline']],
  viewports: ['phone', 'desktop'],
  data: 'synthetic',
  async run(page, inp, { snap }) {
    await snap('header');
    await inp.activate('#data-chip');
    await page.waitFor(`!document.getElementById('data-popover').hidden`, { timeout: 5000 });
    await snap('about-data');
    await inp.activate('#data-chip');
    await inp.activate(inp.phone ? '#btn-more' : '#btn-display');
    await page.waitFor(`!document.getElementById('display-menu').hidden`, { timeout: 5000 });
    await snap('menu');
    await inp.activate('#display-menu [data-group="chart"] button[data-value="night"]');
    await inp.key(null, 'Escape');
  },
};
