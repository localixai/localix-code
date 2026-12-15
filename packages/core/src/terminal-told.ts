/**
 * What the person's terminals tell them beyond their screens, heard for every terminal this
 * connection follows (`_ai.localix/terminals/follow`), shown or not: a command typed at a shell
 * that ended while the person was not looking at it, if it ran as long as Settings › Terminal ›
 * Finished commands asks (`desktop.command-notice`, every copy of Localix Code's one setting); a
 * bell its program rang meanwhile; and the last note its program asked to show them (OSC 9, OSC
 * 777). Kept on the terminal's row (`TerminalEntry.told`) until the person types in it. Whether
 * they were looking is decided as it happens: the terminal shown here, in the window they are at
 * (`term.looking`).
 */
import type {
  TerminalsBellNotification,
  TerminalsNoticeNotification,
  TerminalsStepNotification,
} from '@localix-ai/localixd-sdk'
import type { TerminalTold } from '@localix-code/contracts'
import { NOTICE_AFTER_MS, settingsOf, UNTOLD } from '@localix-code/contracts'

import { changeEntry } from './terminal-entries.ts'
import { showing } from './terminal-panes.ts'
import type { Tx } from './tx.ts'

/** The most characters of a note kept: the words are a program's. */
const NOTE_MOST = 200

/** Whether the person sees terminal `id` now: shown here, in the window they are at. */
function inSight(tx: Tx, id: string): boolean {
  return tx.state.looking && showing(tx, id).length > 0
}

/** The next number of the core's one count. */
function counted(tx: Tx): number {
  const n = tx.state.seq
  tx.state = { ...tx.state, seq: n + 1 }
  return n
}

function toldOf(tx: Tx, id: string): TerminalTold | null {
  return tx.state.view.terminals.list?.find((entry) => entry.id === id)?.told ?? null
}

/** Terminal `id`'s told, changed as `change` makes it; a terminal not listed is listed again. */
function tell(tx: Tx, id: string, change: (told: TerminalTold) => TerminalTold | null): void {
  const told = toldOf(tx, id) ?? UNTOLD
  const next = change(told)
  if (next !== null) changeEntry(tx, id, { told: next })
}

export function onTerminalStep(tx: Tx, params: TerminalsStepNotification): void {
  if (params.step !== 'commandEnded' || params.ranMs === undefined) return
  const after = NOTICE_AFTER_MS[settingsOf(tx.state.prefs).commandNotice]
  if (after === null || params.ranMs < after || inSight(tx, params.terminalId)) return
  const command = { n: counted(tx), exit: params.exit ?? null, ranMs: params.ranMs }
  tell(tx, params.terminalId, (told) => ({ ...told, command }))
}

export function onTerminalBell(tx: Tx, params: TerminalsBellNotification): void {
  if (inSight(tx, params.terminalId)) return
  tell(tx, params.terminalId, (told) =>
    told.bell === null ? { ...told, bell: counted(tx) } : null,
  )
}

export function onTerminalNotice(tx: Tx, params: TerminalsNoticeNotification): void {
  const title = plain(params.title ?? '')
  const body = plain(params.body)
  const words = title === '' ? body : body === '' ? title : `${title}: ${body}`
  if (words === '') return
  const note = { n: counted(tx), words: cut(words) }
  tell(tx, params.terminalId, (told) => ({ ...told, note }))
}

/** The person typed in terminal `id`: what it told them is answered. */
export function typedIn(tx: Tx, id: string): void {
  const told = toldOf(tx, id)
  if (told !== null && told !== UNTOLD) changeEntry(tx, id, { told: UNTOLD })
}

/** Whether the person is at the window now (`term.looking`). */
export function lookingAt(tx: Tx, looking: boolean): void {
  tx.state = { ...tx.state, looking }
}

/** The words cut to the most kept, whole characters as a person sees them. */
function cut(words: string): string {
  const parts = Array.from(new Intl.Segmenter().segment(words), (part) => part.segment)
  return parts.slice(0, NOTE_MOST).join('')
}

/** A program's words as one line: no control character, no run of spaces. */
function plain(words: string): string {
  // oxlint-disable-next-line no-control-regex -- control characters are what is taken out.
  const spaced = words.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
  return spaced.trim().split(/\s+/).join(' ')
}
