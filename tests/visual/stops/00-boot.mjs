// Tour stop 00: the app as first opened, home sheet at its opening height (Josh points 5, 11, 13).
// The loading, failure and Expand states have stops of their own.
import { ALLOW } from '../lib/steps.mjs';

export default {
  id: '00-boot',
  owner: 'W3-05',
  gate: true,
  viewports: ['phone', 'desktop'],
  allowOverlap: [...ALLOW.mapUnderControls],
  data: 'synthetic',
  async run() { /* nothing to do: the runner has loaded the app and waited for idle */ },
};
