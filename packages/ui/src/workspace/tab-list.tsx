/**
 * The chat's open tabs on a phone, a page of its drawer: the web pages, the devices, then the terminals,
 * whichever device opened them, so the work goes on from either. A page's row says its title and
 * its address; a terminal's what runs in it (its title, else its program) and where, and, when an
 * agent in it said so, what it is doing: one that needs the person says so first. Each row has its
 * own Close at its end, as a browser's tabs have: a terminal's shell ends with it, as closing its
 * tab does. Two pages or more close in one press. New Terminal opens the person's shell in the
 * project, and Open Device the choice of one. A terminal that ended stays until it is closed, with how it ended. Before the daemon
 * answers, a quiet line; with none, one line of what would be here.
 */
import type { TerminalEntry, TerminalState } from '@localix-code/contracts'

import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { endedText } from '../terminals/terminal-chrome.tsx'
import { lastName, terminalName } from '../terminals/terminal-name.ts'
import { NEW_DEVICE } from './keys.ts'

/** What a state says of the terminal, where it says something. */
const STATE_TEXT: { readonly [S in TerminalState]: string | null } = {
  blocked: 'Needs you',
  error: 'Failed',
  done: 'Done',
  working: 'Working',
  idle: null,
}

/** A web page as its row names it. */
export interface PageRow {
  readonly id: string
  readonly url: string
  /** Null until it came. */
  readonly title: string | null
}

export interface TabListProps {
  readonly pages: readonly PageRow[]
  readonly openPage: (id: string) => void
  readonly closePages: (ids: readonly string[]) => void
  /** The devices whose screens are tabs, by name. */
  readonly devices: readonly string[]
  /** Opens a device's tab, or with null the choice of one; null where the host has no devices. */
  readonly openDevice: ((id: string | null) => void) | null
  readonly closeDevice: (id: string) => void
  /** Null until the daemon has listed them. */
  readonly list: readonly TerminalEntry[] | null
  readonly open: (id: string) => void
  /** Opens the person's shell in the project; null while it cannot be. */
  readonly start: (() => void) | null
  /** Ends a terminal's shell from its row. */
  readonly close: (id: string) => void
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

/** One row: what it is, pressed to show it, and at its end its own Close. */
function Row(props: {
  readonly icon: IconName
  readonly wants?: boolean
  readonly name: string
  readonly detail?: string
  readonly press: () => void
  /** Absent for a row that is an act, not a tab. */
  readonly close?: () => void
}) {
  const { name, detail = '', close } = props
  return (
    <li className="lx-session-row lx-tab-row">
      <button type="button" className="lx-session-button" onClick={props.press}>
        <span className={props.wants ? 'lx-row-lead lx-row-waiting' : 'lx-row-lead'}>
          <Icon name={props.icon} />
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
      {close ? (
        <button
          type="button"
          className="lx-line-button"
          aria-label={`Close ${name}`}
          onClick={close}
        >
          <Icon name="cross" size={16} />
        </button>
      ) : null}
    </li>
  )
}

/** A terminal's row. */
function TerminalRow(props: {
  readonly entry: TerminalEntry
  readonly open: (id: string) => void
  readonly close: (id: string) => void
}) {
  const { entry } = props
  const name = terminalName(entry, entry.title)
  const wants = WANTS.has(entry.state)
  return (
    <Row
      icon={wants ? 'warn' : 'terminal'}
      wants={wants}
      name={name}
      detail={detailOf(entry, name)}
      press={() => props.open(entry.id)}
      close={() => props.close(entry.id)}
    />
  )
}

/** An address without what every one starts with. */
const bare = (url: string): string => url.replace(/^https?:\/\//, '').replace(/\/$/, '')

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

export function TabList(props: TabListProps) {
  const { pages, devices, openDevice, list, start } = props
  const none = pages.length === 0 && devices.length === 0 && list?.length === 0
  return (
    <section className="lx-sessions" aria-label="Tabs">
      <ul className="lx-session-rows">
        {start ? <Row icon="plus" name="New Terminal" press={start} /> : null}
        {openDevice ? <Row icon="plus" name={NEW_DEVICE} press={() => openDevice(null)} /> : null}
        {pages.map(({ id, url, title }) => (
          <Row
            key={id}
            icon="globe"
            name={title ?? bare(url)}
            {...(title === null ? {} : { detail: bare(url) })}
            press={() => props.openPage(id)}
            close={() => props.closePages([id])}
          />
        ))}
        {devices.map((id) => (
          <Row
            key={id}
            icon="phone"
            name={id}
            press={() => openDevice?.(id)}
            close={() => props.closeDevice(id)}
          />
        ))}
        {ordered(list ?? []).map((entry) => (
          <TerminalRow key={entry.id} entry={entry} open={props.open} close={props.close} />
        ))}
        {pages.length > 1 ? (
          <Row
            icon="cross"
            name="Close All Pages"
            press={() => props.closePages(pages.map(({ id }) => id))}
          />
        ) : null}
      </ul>
      {list === null ? <p className="lx-quiet lx-list-note">Asking for the terminals…</p> : null}
      {none ? <p className="lx-quiet lx-list-note">No Tabs</p> : null}
    </section>
  )
}
