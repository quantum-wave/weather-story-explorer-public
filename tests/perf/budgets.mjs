// The performance budgets (DESIGN-SPEC 14.3, TEST-10). Fixed numbers: a missed budget is reported with its measured number and the
// stage that misses, and is never met by editing a threshold here (tests/perf/gate.test.mjs pins them).
export const BUDGETS = Object.freeze({
  throttle: 4,           // CDP Emulation.setCPUThrottlingRate while the frame and long-task budgets are measured
  frameP95Ms: 24,        // p95 of renderer.stats().frameMs, per view and gesture, at the phone viewport
  longTaskMs: 100,       // no longtask longer than this inside a gesture or in the 2 s after it
  settleMs: 2000,        // the window after a gesture that the long-task budget also covers
  crispWaitMs: 4000,     // after that window, how much longer the finished full-resolution map may take to appear (the measured page reads every frame back)
  bytesPhone: 48 * 1024 * 1024,   // renderer.stats().bytes after 20 pans, 390 x 844
  bytesDesktop: 96 * 1024 * 1024, // the same at 1440 x 900
  heapBytes: 150 * 1024 * 1024,   // JS heap (Runtime.getHeapUsage usedSize) peak
  pans: 20,
  minComposed: 10,       // playing must compose at least this many frames: a gate that sees only blits and half frames has measured a stalled map
  minFrames: 20,         // a phase with fewer frames than this has no p95 worth judging: it fails as 'too few frames to judge'
});
// base: ground fills and linework; raster: field paint and blit; contour; label; marks: lens marks, lens labels, annotations; overlay: the registered overlays;
// cached: the cached base layers drawn into the frame; blit: the frame (or its low-res twin) drawn to the screen canvas; unattributed: the frame's cost minus the named stages.
export const STAGES = ['base', 'raster', 'contour', 'label', 'marks', 'overlay', 'cached', 'blit', 'unattributed'];
