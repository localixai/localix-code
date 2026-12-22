/**
 * The browser probe, installed in a page's window, and by a host that reads them in the windows of
 * its frames of other sites, each its own: its parts started in order, once. The one build of it
 * every host uses is `build/probe-build.ts`: Chrome's extension puts it into a tab's isolated
 * world, the app's shell into a page's content world.
 */
import { watchLeaving } from './changes'
import { ENTRY, expose } from './evaluate'
import { start } from './start'
import { watchTold } from './told'

// A window the probe is in already gets nothing: the first probe in it keeps answering.
if (!window[ENTRY]) {
  start()
  watchLeaving()
  watchTold()
  expose()
}
