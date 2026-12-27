// Tour stop 07: dark and light themes, switched from the Display menu (More on the phone) with real taps and clicks (Josh points 4, 6, 7, 14).
// Gated since W3-04.
export default {
  id: '07-themes',
  owner: 'W3-04',
  gate: true,
  // the open menu floats over the chart and panel by design
  allowOverlap: [['#map', '*'], ['#display-menu', '#stage'], ['#display-menu', '#home'], ['#data-popover', '#stage'], ['#data-popover', '#home'], ['#data-popover', '#timeline'], ['#display-menu', '#timeline']],
  viewports: ['phone', 'desktop'],
  data: 'synthetic',
  theme: 'dark',
  async run(page, inp, { snap }) {
    await snap('dark');
    await inp.activate(inp.phone ? '#btn-more' : '#btn-display');
    await page.waitFor(`!document.getElementById('display-menu').hidden`, { timeout: 5000 });
    await inp.activate('#display-menu [data-group="theme"] button[data-value="light"]');
    await page.waitFor(`document.documentElement.dataset.theme === 'light'`, { timeout: 5000 });
    await inp.key(null, 'Escape');
    await page.waitFor(`document.getElementById('display-menu').hidden`, { timeout: 5000 });
  },
};
