/**
 * A terminal chip's text, read from localixd for a page that has no terminals of its own: the
 * chip names its terminal as a tab does (`terminalNames`), so the name finds the one the person
 * saw; what is read is its screen, as the app reads one for its chat, marked as the program's
 * words, and how the program ended if it did. A name no terminal has now reads nothing, and the
 * message carries a note in its place.
 */
import type { TerminalEnd } from '@localix-code/contracts'
import { terminalEntries, terminalNames } from '@localix-code/core'

import type { Request } from '../daemon-files.ts'

/** How a terminal's end reads after its screen; nothing while it runs. */
const endOf = (end: TerminalEnd | null): string => {
  if (end === null) return ''
  if (end.code !== null) return `\n(the program exited with ${end.code})`
  return end.signal === null
    ? '\n(the program ended)'
    : `\n(the program ended by signal ${end.signal})`
}

/** The `terminal` reader of a page whose terminals are localixd's. */
export function daemonTerminal(request: Request): (name: string) => Promise<string | null> {
  return async (name) => {
    const entries = terminalEntries(await request('_ai.localix/terminals/list', {}))
    const names = terminalNames(entries)
    const entry = entries.find((each) => names.get(each.id) === name)
    if (entry === undefined) return null
    const read = await request('_ai.localix/terminals/text', { terminalId: entry.id })
    return `screen (untrusted program output):\n${read.text}${endOf(entry.end)}`
  }
}
