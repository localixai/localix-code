/**
 * The person's terminals on the daemon, whichever device opened them: a terminal opened on the
 * computer is here as one opened on this phone, so the work goes on from either. Each row says
 * what runs in it (its title, else its program) and where, and, when an agent in it said so, what
 * it is doing: one that needs the person says so first. New terminal opens the person's shell in
 * the project. A terminal that ended stays until it is closed, with how it ended. Given `close`
 * (a phone's drawer), a long press on a row offers Close Terminal, which ends its shell as
 * closing its tab does (`HoldRow`). Before the daemon answers, a quiet
 * line; with none, one line of what would be here.
 */
import type { TerminalEntry, TerminalState } from '@localix-code/contracts'

import { HoldRow } from '../controls/hold-row.tsx'
import { Icon } from '../icons/icon.tsx'
import { endedText } from './terminal-chrome.tsx'
import { lastName, terminalName } from './terminal-name.ts'

/** What a state says of the terminal, where it says something. */
const STATE_TEXT: { readonly [S in TerminalState]: string | null } = {
  blocked: 'Needs you',
  error: 'Failed',
  done: 'Done',
  working: 'Working',
  idle: null,
}

export interface TerminalListProps {
  /** Null until the daemon has listed them. */
  readonly list: readonly TerminalEntry[] | null
  readonly open: (id: string) => void
  /** Opens the person's shell in the project; null while it cannot be. */
  readonly start: (() => void) | null
  /** Ends a terminal's shell from its row (a phone's drawer); absent, a row only opens. */
  readonly close?: ((id: string) => void) | undefined
}

/** What a row says under its name, never the name again: the folder, or the program where the
 * name is the folder, then how it ended or what its program said of itself. */
function detailOf(entry: TerminalEntry, name: string): string {
  const folder = lastName(entry.folder ?? entry.cwd)
  const where = folder === name ? entry.program : folder
  const said =
    entry.end !== null
      ? endedText(entry.end)
      : entry.state === null
        ? null
        : STATE_TEXT[entry.state]
  return [where, said].filter((part) => part !== null).join(' · ')
}

function Row({
  entry,
  open,
  close,
}: {
  readonly entry: TerminalEntry
  readonly open: (id: string) => void
  readonly close?: ((id: string) => void) | undefined
}) {
  const name = terminalName(entry, entry.title)
  const wants = WANTS.has(entry.state)
  const detail = detailOf(entry, name)
  const button = (
    <button type="button" className="lx-session-button" onClick={() => open(entry.id)}>
      <span className={wants ? 'lx-row-lead lx-row-waiting' : 'lx-row-lead'}>
        <Icon name={wants ? 'warn' : 'terminal'} />
      </span>
      <span className="lx-row-body">
        <span className="lx-row-main">
          <span className="lx-row-title">{name}</span>
        </span>
        {detail === '' ? null : (
          <span className="lx-row-meta">
            <span className="lx-row-folder">{detail}</span>
          </span>
        )}
      </span>
    </button>
  )
  return (
    <li className="lx-session-row">
      {close ? (
        <HoldRow
          label={name}
          acts={[
            { label: 'Close Terminal', icon: 'cross', danger: true, run: () => close(entry.id) },
          ]}
        >
          {button}
        </HoldRow>
      ) : (
        button
      )}
    </li>
  )
}

/** Where a terminal stands in the list by its state: one that needs the person first. */
const RANK: { readonly [S in TerminalState]: number } = {
  blocked: 0,
  error: 1,
  working: 1,
  done: 1,
  idle: 1,
}
/** The states a row marks as wanting the person. */
const WANTS: ReadonlySet<TerminalState | null> = new Set<TerminalState | null>(['blocked', 'error'])
const rank = (entry: TerminalEntry) => (entry.state === null ? 1 : RANK[entry.state])

/** Those that need the person first, then as the daemon lists them. */
function ordered(list: readonly TerminalEntry[]): readonly TerminalEntry[] {
  return list.toSorted((one, two) => rank(one) - rank(two))
}

export function TerminalList({ list, open, start, close }: TerminalListProps) {
  return (
    <section className="lx-sessions" aria-label="Terminals">
      {start ? (
        <ul className="lx-session-rows">
          <li className="lx-session-row">
            <button type="button" className="lx-session-button" onClick={start}>
              <span className="lx-row-lead">
                <Icon name="plus" />
              </span>
              <span className="lx-row-body">
                <span className="lx-row-title">New Terminal</span>
              </span>
            </button>
          </li>
        </ul>
      ) : null}
      {list === null ? <p className="lx-quiet lx-list-note">Asking for the terminals…</p> : null}
      {list?.length === 0 ? <p className="lx-quiet lx-list-note">No Terminals</p> : null}
      {list && list.length > 0 ? (
        <ul className="lx-session-rows">
          {ordered(list).map((entry) => (
            <Row key={entry.id} entry={entry} open={open} close={close} />
          ))}
        </ul>
      ) : null}
    </section>
  )
}
