/**
 * The browser probe, installed in a tab's top window before any script of the page runs: its
 * parts started in order, once. A host bundles it (`@localix-code/hands/probe`) and puts it into
 * its pages: Chrome's build (`apps/chrome/vite.config.ts`) into `hands/probe.js`, which its
 * `probe-link.ts` puts into a tab's isolated world.
 */
import { watchChanges } from './changes'
import { ENTRY, expose } from './evaluate'
import { watchFeedback } from './feedback'
import { watchRequests } from './network'
import { start } from './start'
import { watchTold } from './told'

// A frame's document, or a window the probe is in already, gets nothing: the native side calls
// the top window's alone, and the first probe in it keeps answering.
if (window.top === window && !window[ENTRY]) {
  start()
  watchChanges()
  watchRequests()
  watchTold()
  watchFeedback()
  expose()
}
