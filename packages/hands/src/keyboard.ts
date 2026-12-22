/**
 * Keys an agent names, as a page takes them: those a browser itself acts on (Ctrl+R reloads,
 * Alt+Left goes back) done by the browser, since a page hears them and does nothing, the rest
 * pressed in the page in runs.
 */
import type { PagePort } from './page.ts'
import type { ToolbarControl } from './reading.ts'

/** A modifier a browser's own shortcuts are held with. */
const command = (part: string) => ['ctrl', 'control', 'meta', 'cmd', 'command'].includes(part)

/** What of the browser's own a key does, or null: Ctrl+R, Cmd+R and F5 reload; Alt+Left and Cmd+[
 *  go back, Alt+Right and Cmd+] forward. */
function browsers(key: string): ToolbarControl | null {
  const parts = key.toLowerCase().split('+')
  const last = parts.pop() ?? ''
  if (last === 'f5' && parts.every((part) => part === 'shift' || command(part))) return 'reload'
  if (parts.length === 0) return null
  if (parts.every((part) => part === 'alt')) {
    if (/^(arrow)?left$/.test(last)) return 'back'
    if (/^(arrow)?right$/.test(last)) return 'forward'
  }
  if (!parts.some(command) || !parts.every((part) => command(part) || part === 'shift')) return null
  return last === 'r' ? 'reload' : last === '[' ? 'back' : last === ']' ? 'forward' : null
}

/** Keys pressed, the browser's own among them done by the browser. */
export async function press(page: PagePort, keys: readonly string[], delay: number): Promise<void> {
  let run: string[] = []
  const flush = async () => {
    if (run.length === 0) return
    const pressed = await page.keys(run, delay)
    if (pressed < run.length) {
      throw new Error(
        `only the first ${pressed} of ${run.length} keys were pressed: a call presses that many at most`,
      )
    }
    run = []
  }
  for (const key of keys) {
    const control = browsers(key)
    if (control === null) {
      run.push(key)
      continue
    }
    await flush()
    await page.toolbar(control)
  }
  await flush()
}
