//! The browser probe, installed in a tab's top window before any script of the page runs: its
//! parts started in order, once. ui/build.ts bundles it into `probe.js`; the page's hands in
//! Chrome (apps/chrome) build it for themselves and give it the run's secrets.
import { watchChanges } from './changes'
import { expose } from './evaluate'
import { watchFeedback } from './feedback'
import { watchRequests } from './network'
import { start } from './start'
import { watchTold } from './told'

// A frame's document, or a window the probe is in already, gets nothing: the native side calls
// the top window's alone, and the first probe in it keeps answering.
if (window.top === window && !window.__dloop_call) {
  start()
  watchChanges()
  watchRequests()
  watchTold()
  watchFeedback()
  expose()
}
