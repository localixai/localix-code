/**
 * The addresses the app is opened by (`returns`, the shell's deep-link plugin on macOS and
 * Android): the one it was started by, then each that brings it to the front while it runs. The
 * account's sign-in comes back by one (`app-account.ts`); what an address means is the page's.
 */
import { consoleLog } from '@localix-code/runtime'
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link'

const warn = (error: unknown) => consoleLog.warn(`the app's address: ${String(error)}`)

export function tauriReturns(heard: (url: string) => void): void {
  const each = (urls: readonly string[] | null) => {
    for (const url of urls ?? []) heard(url)
  }
  void getCurrent().then(each, warn)
  void onOpenUrl(each).catch(warn)
}
