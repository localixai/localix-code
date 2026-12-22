/**
 * The terminals' events in the Event Center (`events.ts`): the last note a program asked to show
 * the person (OSC 9, OSC 777) and a bell it rang while they were not looking, both what programs
 * say; a command typed at a shell that ended out of sight (Commands Finished), with how it ended
 * and how long it ran; a program that ended; and what a program says of its own state (OSC 7501).
 * What a terminal told stays until the person types in it (`TerminalEntry.told`, kept by the core);
 * each is keyed by its number, so the same terminal telling again is news of its own. Pure.
 */
import type {
  TerminalEnd,
  TerminalEntry,
  TerminalState,
  UnseenCommand,
} from '@localix-code/contracts'
import { terminalNames } from '@localix-code/view'

import { folderName } from '../lib/paths.ts'
import { endedText } from '../terminals/terminal-chrome.tsx'
import type { EventKind, WindowEvent } from './event-kinds.ts'

interface Said {
  readonly kind: EventKind
  /** What tells it apart among the terminal's events: its kind, and its number where it has one. */
  readonly mark: string
  readonly words: string
}

/** What a program's own state (OSC 7501) makes of its terminal: an event, and its words. */
const SAID: { readonly [S in TerminalState]: Said | null } = {
  blocked: { kind: 'said', mark: 'said', words: 'Needs you' },
  error: { kind: 'failed', mark: 'failed', words: 'Failed' },
  done: { kind: 'finished', mark: 'finished', words: 'Done' },
  working: null,
  idle: null,
}

/** A program that ended: failed where it ended with a code or a signal, else quietly finished. */
function endOf(end: TerminalEnd): Said {
  const kind = end.signal !== null || (end.code !== null && end.code !== 0) ? 'failed' : 'finished'
  return { kind, mark: kind, words: endedText(end) }
}

/** A time as a person reads it: `45s`, `4m 12s`, `1h 1m`. */
function lasted(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
}

/** How a command ended, in words: its code, and how long it ran. */
function finished(command: UnseenCommand): string {
  const took = lasted(command.ranMs)
  if (command.exit === 0) return `Finished in ${took}`
  if (command.exit === null) return `Ended after ${took}`
  return `Failed with ${command.exit} after ${took}`
}

/** Everything one terminal has for the person: its note, bell, command, then its end or state. */
function saidOf(entry: TerminalEntry): Said[] {
  const { note, bell, command } = entry.told
  const said: (Said | null)[] = [
    note === null ? null : { kind: 'said', mark: `note:${note.n}`, words: note.words },
    bell === null ? null : { kind: 'said', mark: `bell:${bell}`, words: 'Rang the bell' },
    command === null
      ? null
      : { kind: 'command', mark: `command:${command.n}`, words: finished(command) },
    entry.end !== null ? endOf(entry.end) : entry.state === null ? null : SAID[entry.state],
  ]
  return said.filter((each) => each !== null)
}

export function terminalEvents(terminals: readonly TerminalEntry[]): WindowEvent[] {
  const names = terminalNames(terminals)
  return terminals.flatMap((entry) => {
    const title = names.get(entry.id) ?? 'Terminal'
    const place = folderName(entry.folder ?? entry.cwd)
    return saidOf(entry).map((said) => ({
      key: `terminal:${entry.id}:${said.mark}`,
      kind: said.kind,
      title,
      detail: `${said.words} · ${place}`,
      lead: { to: 'terminal', id: entry.id } as const,
    }))
  })
}
