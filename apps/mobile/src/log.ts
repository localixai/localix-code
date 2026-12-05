/**
 * The phone's log: the WebView's console, which Android hands to `adb logcat` (the `chromium`
 * tag), so a failure on the phone can be read from a computer. Never a prompt, a reply or the
 * token: the runtime logs only what happened, by its kind.
 */
import type { Log } from '@localix-code/runtime'

/* oxlint-disable no-console -- the console is this log's one place to write. */
export const consoleLog: Log = {
  debug: () => undefined,
  info: (message) => console.info(message),
  warn: (message) => console.warn(message),
  error: (message) => console.error(message),
}
/* oxlint-enable no-console */
