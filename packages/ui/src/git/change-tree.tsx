/**
 * The Git panel's changes as one tree with one Tab stop, as the desktop's: the groups (Merge
 * Conflicts, Staged Changes, Changes), their folders and files, each row's actions at its end
 * (open, stage or unstage, discard), the keys (arrows, Return for the diff, Space to stage or
 * unstage, Backspace to discard) and a count of the files past the ones told.
 */
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react'
import { useEffect } from 'react'

import type { ByKind, Group, Row } from '@localix-code/view/git'
import { basename, byKind, isFile, spoken } from '@localix-code/view/git'

import { FileIcon } from '../controls/file-icon.tsx'
import { Icon } from '../icons/icon.tsx'
import { ROW, TYPE } from '../kit/classes.ts'
import type { IconName } from '../lib/icon-names.ts'
import { cn } from '../kit/cn.ts'
import { ChangeCount } from '../session/tools/change-parts.tsx'

/** What a row asks of the panel: its diff, its file opened, or an operation on what it holds. */
export type Ask = 'diff' | 'open' | 'stage' | 'unstage' | 'discard' | 'toggle'

interface Action {
  readonly ask: Ask
  readonly name: string
  readonly icon: IconName
}

const OPEN: Action = { ask: 'open', name: 'Open File', icon: 'file' }
const STAGE: Action = { ask: 'stage', name: 'Stage Changes', icon: 'plus' }
const UNSTAGE: Action = { ask: 'unstage', name: 'Unstage Changes', icon: 'minus' }
const DISCARD: Action = { ask: 'discard', name: 'Discard Changes', icon: 'undo' }

/** What a row of each group does to what it holds. */
const OWN: Readonly<Record<Group, readonly Action[]>> = {
  staged: [UNSTAGE],
  changes: [DISCARD, STAGE],
  conflicts: [STAGE],
}

/** What a group's own row does to the whole group. */
const WHOLE: Readonly<Record<Group, readonly Action[]>> = {
  staged: [{ ...UNSTAGE, name: 'Unstage All' }],
  changes: [
    { ...DISCARD, name: 'Discard All' },
    { ...STAGE, name: 'Stage All' },
  ],
  conflicts: [{ ...STAGE, name: 'Stage All' }],
}

const ACTIONS: ByKind<readonly Action[]> = {
  group: (row) => WHOLE[row.group],
  folder: (row) => OWN[row.group],
  file: (row) => [OPEN, ...OWN[row.group]],
}

/** The buttons a row offers, in their order at its end. */
const actions = (row: Row): readonly Action[] => byKind(row, ACTIONS)

/** The letters of a file gone from the work tree: its name is struck through. */
const GONE: ReadonlySet<string> = new Set(['D'])

/** A file's letter in the tone of its state. */
const TONES: Readonly<Record<string, string>> = {
  M: 'text-warning',
  T: 'text-warning',
  A: 'text-success',
  U: 'text-success',
  D: 'text-destructive',
  '!': 'text-destructive',
  R: 'text-info',
  C: 'text-info',
}

const rowId = (at: number) => `lx-git-row-${at}`

function TreeRow(props: {
  readonly row: Row
  readonly at: number
  readonly picked: boolean
  readonly busy: boolean
}) {
  const { row, at, picked, busy } = props
  return (
    <div
      id={rowId(at)}
      role="treeitem"
      aria-level={row.depth}
      aria-expanded={isFile(row) ? undefined : row.open}
      aria-selected={picked}
      aria-label={spoken(row)}
      data-key={row.key}
      style={{ paddingLeft: 4 + (row.depth - 1) * 12 }}
      className={cn(
        'group/row flex h-(--tree-row) cursor-default items-center gap-1.5 pr-1 text-xs text-text-soft pointer-coarse:text-sm',
        ROW.base,
        picked ? ROW.chosen : ROW.hover,
      )}
    >
      <span className="flex w-4 shrink-0 justify-center text-text-faint">
        {isFile(row) ? null : <Icon name={row.open ? 'chevron-down' : 'chevron-right'} size={12} />}
      </span>
      <RowName row={row} />
      <span className="ml-auto flex shrink-0 items-center gap-0.5">
        <span className="hidden items-center gap-0.5 group-focus-within/row:flex group-hover/row:flex group-aria-selected/row:flex pointer-coarse:flex">
          {actions(row).map((one) => (
            <button
              key={one.ask}
              type="button"
              tabIndex={-1}
              data-ask={one.ask}
              disabled={busy && one.ask !== 'open'}
              aria-label={one.name}
              title={one.name}
              className="lx-icon-button lx-icon-button-sm"
            >
              <Icon name={one.icon} />
            </button>
          ))}
        </span>
        <RowEnd row={row} />
      </span>
    </div>
  )
}

const NAMES: ByKind<ReactNode> = {
  group: (row) => <span className="min-w-0 truncate font-medium text-foreground">{row.title}</span>,
  folder: (row) => <span className="min-w-0 truncate">{row.label}</span>,
  file: (row) => (
    <>
      <FileIcon path={row.entry.path} size={16} />
      <span
        className={cn(
          'min-w-0 shrink truncate text-foreground',
          GONE.has(row.entry.status) && 'line-through',
        )}
      >
        {basename(row.entry.path)}
      </span>
      {row.folder && row.depth === 2 ? (
        <span className="min-w-0 flex-1 truncate text-text-faint" dir="ltr">
          {row.folder}
        </span>
      ) : null}
    </>
  ),
}

const RowName = ({ row }: { readonly row: Row }) => byKind(row, NAMES)

const ENDS: ByKind<ReactNode> = {
  group: (row) => <span className={cn('px-1 text-text-faint', TYPE.number)}>{row.count}</span>,
  folder: () => null,
  file: (row) => {
    const { added, removed, status } = row.entry
    return (
      <>
        {added === null && removed === null ? null : (
          <ChangeCount added={added ?? 0} removed={removed ?? 0} />
        )}
        <span
          aria-hidden="true"
          className={cn(
            'w-4 shrink-0 text-center font-mono text-3xs font-semibold',
            TYPE.number,
            TONES[status] ?? 'text-text-faint',
          )}
        >
          {status}
        </span>
      </>
    )
  },
}

const RowEnd = ({ row }: { readonly row: Row }) => byKind(row, ENDS)

export interface ChangeTreeProps {
  readonly rows: readonly Row[]
  readonly pick: string | null
  readonly setPick: (key: string | null) => void
  readonly ask: (what: Ask, row: Row) => void
  readonly busy: boolean
  readonly more: number
}

/** The key a row takes (Space stages or unstages, Backspace discards), or none. */
function keyed(row: Row, key: string): Ask | null {
  const own = actions(row)
  if (key === ' ')
    return own.find((one) => one.ask === 'stage' || one.ask === 'unstage')?.ask ?? null
  if (key === 'Backspace' || key === 'Delete') {
    return own.some((one) => one.ask === 'discard') ? 'discard' : null
  }
  return null
}

/** Where the arrows and Home/End move the pick from `at`; -2 when the key is not theirs. */
function moved(rows: readonly Row[], at: number, key: string): number {
  if (key === 'ArrowDown') return Math.min(rows.length - 1, at + 1)
  if (key === 'ArrowUp') return at < 0 ? 0 : Math.max(0, at - 1)
  if (key === 'Home') return 0
  if (key === 'End') return rows.length - 1
  return -2
}

export function ChangeTree(props: ChangeTreeProps) {
  const { rows, pick, setPick, ask, busy, more } = props
  const at = pick === null ? -1 : rows.findIndex((row) => row.key === pick)
  useEffect(() => {
    if (at >= 0) document.getElementById(rowId(at))?.scrollIntoView?.({ block: 'nearest' })
  }, [at])
  function clicked(event: MouseEvent) {
    const target = event.target as Element
    const key = target.closest<HTMLElement>('[role="treeitem"]')?.dataset['key']
    const row = rows.find((one) => one.key === key)
    if (row === undefined) return
    setPick(row.key)
    const button = target.closest<HTMLButtonElement>('button[data-ask]')
    if (button !== null) {
      if (!button.disabled) ask(button.dataset['ask'] as Ask, row)
      return
    }
    ask(isFile(row) ? 'diff' : 'toggle', row)
  }
  function pressed(event: KeyboardEvent) {
    if (event.ctrlKey || event.altKey || event.metaKey) return
    const row = rows[at]
    const to = moved(rows, at, event.key)
    if (to !== -2) {
      event.preventDefault()
      const next = rows[to]
      if (next !== undefined) setPick(next.key)
      return
    }
    if (row === undefined) return
    if (event.key === 'Enter') ask(isFile(row) ? 'diff' : 'toggle', row)
    else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      if (isFile(row) || row.open === (event.key === 'ArrowRight')) return
      ask('toggle', row)
    } else {
      const what = keyed(row, event.key)
      if (what === null) return
      if (!busy) ask(what, row)
    }
    event.preventDefault()
  }
  return (
    <div
      role="tree"
      aria-label="Changes"
      tabIndex={0}
      aria-activedescendant={at >= 0 ? rowId(at) : undefined}
      onClick={clicked}
      onKeyDown={pressed}
      onFocus={() => {
        const first = rows[0]
        if (at < 0 && first !== undefined) setPick(first.key)
      }}
      className="flex flex-col outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--control-border-focus)]"
    >
      {rows.map((row, place) => (
        <TreeRow key={row.key} row={row} at={place} picked={place === at} busy={busy} />
      ))}
      {more > 0 ? (
        <p className="m-0 px-3 py-1 text-xs text-text-faint">
          {`${more.toLocaleString('en-US')} more`}
        </p>
      ) : null}
    </div>
  )
}
