/**
 * The log of a host that is a page: its console (the phone's WebView hands it to `adb logcat`
 * under the `chromium` tag; the browser shows a panel's in its developer tools). Never a prompt, a
 * reply or a token: the runtime logs only what happened, by its kind.
 */
import type { Log } from './log.ts'

/* oxlint-disable no-console -- the console is this log's one place to write. */
export const consoleLog: Log = {
  debug: () => undefined,
  info: (message) => console.info(message),
  warn: (message) => console.warn(message),
  error: (message) => console.error(message),
}
/* oxlint-enable no-console */
