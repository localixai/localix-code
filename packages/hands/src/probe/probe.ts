/**
 * The browser probe, installed in a page's window, and by a host that reads them in the windows of
 * its frames of other sites, each its own: its parts started in order, once. A host bundles it (`@localix-code/hands/probe`) and puts it into
 * its pages: Chrome's build (`apps/chrome/vite.config.ts`) into `hands/probe.js`, which its
 * `probe-link.ts` puts into a tab's isolated world.
 */
import { watchLeaving } from './changes'
import { ENTRY, expose } from './evaluate'
import { watchFeedback } from './feedback'
import { watchRequests } from './network'
import { start } from './start'
import { watchTold } from './told'

// A window the probe is in already gets nothing: the first probe in it keeps answering.
if (!window[ENTRY]) {
  start()
  watchLeaving()
  watchRequests()
  watchTold()
  watchFeedback()
  expose()
}
