/**
 * The Git panel's branch row, as the desktop's: the repository shown when the project holds
 * several (`repo-picker.tsx`), the branch and its menu (the branches, then New
 * Branch…, which names the new one in place), the sync button (pull what is behind, else push
 * what is ahead, else fetch) or Publish for a branch with no upstream, and More (fetch, pull,
 * push, amend or undo the last commit, the tree or a list, refresh). The branch's name scrolls
 * sideways when the panel is narrow; the buttons keep their place at the row's end.
 */
import { useRef, useState } from 'react'

import type { GitOp, State } from '@localix-code/view/git'
import { DOING, NETWORK, syncing } from '@localix-code/view/git'

import { Button } from '../controls/button.tsx'
import { Menu } from '../controls/menu.tsx'
import type { ListEntry } from '../controls/option-list.tsx'
import { Icon } from '../icons/icon.tsx'
import { FOCUS, ROW, TYPE } from '../kit/classes.ts'
import { useEdges } from '../lib/use-edges.ts'
import { cn } from '../kit/cn.ts'
import { RepoPicker } from './repo-picker.tsx'

const NEW_BRANCH = '\u0000new-branch'

export interface BranchRowProps {
  readonly state: State
  readonly busy: string | null
  readonly does: (op: GitOp) => void
  readonly list: boolean
  readonly setList: (list: boolean) => void
  readonly amend: () => void
  readonly refresh: () => void
  /** Shows another repository of the project; none when the port cannot switch. */
  readonly pickRepo?: (folder: string) => void
}

function BranchMenu(props: BranchRowProps & { readonly name: () => void }) {
  const { state, busy, does } = props
  const label = state.detached ? `Detached at ${state.head ?? ''}` : (state.branch ?? 'No Branch')
  const doing = state.operation === null ? null : (DOING[state.operation] ?? null)
  const entries: ListEntry[] = [
    ...state.branches.map((branch) => ({
      id: branch.name,
      label: branch.name,
      checked: branch.current,
    })),
    { id: NEW_BRANCH, label: 'New Branch…', lead: <Icon name="plus" />, group: '' },
  ]
  const row = useRef<HTMLDivElement>(null)
  const edges = useEdges(row)
  return (
    <div
      ref={row}
      className="lx-across min-w-0 flex-1"
      data-fade-start={edges.start || undefined}
      data-fade-end={edges.end || undefined}
    >
      <Menu
        label="Branches"
        align="start"
        side="bottom"
        fixed
        entries={entries}
        filter="Find a branch"
        pick={(entry) => {
          if (entry.id === NEW_BRANCH) props.name()
          else if (entry.id !== state.branch) does({ op: 'checkout', branch: entry.id })
        }}
        trigger={(trigger) => (
          <button
            {...trigger}
            type="button"
            disabled={busy !== null}
            title={doing === null ? label : `${label}, ${doing.toLowerCase()}`}
            className={cn(
              ROW.base,
              ROW.hover,
              FOCUS,
              'flex h-7 shrink-0 items-center gap-1.5 px-1.5 text-xs text-foreground',
            )}
          >
            <Icon name="branch" size={14} className="shrink-0 text-text-soft" />
            <span className="whitespace-nowrap">{label}</span>
            {doing === null ? null : <span className="text-warning">{doing}</span>}
            <Icon name="chevron-down" size={12} className="shrink-0 opacity-60" />
          </button>
        )}
      />
    </div>
  )
}

function SyncButton({ state, busy, does }: BranchRowProps) {
  if (state.upstream === null) {
    if (!state.remote || state.detached) return null
    return (
      <Button
        look="quiet"
        icon="publish"
        disabled={busy !== null}
        aria-busy={busy === 'push' || undefined}
        title="Publish the branch"
        onClick={() => does({ op: 'push' })}
      >
        Publish
      </Button>
    )
  }
  const sync = syncing(state)
  const moving = busy !== null && NETWORK.has(busy)
  return (
    <button
      type="button"
      disabled={busy !== null}
      aria-busy={moving || undefined}
      aria-label={sync.name}
      title={sync.name}
      onClick={() => does({ op: sync.op })}
      className={cn(
        ROW.base,
        ROW.hover,
        FOCUS,
        'flex h-7 shrink-0 items-center gap-1 px-1.5 text-xs text-text-soft',
        TYPE.number,
      )}
    >
      {moving || (state.ahead === 0 && state.behind === 0) ? (
        <Icon
          name="sync"
          size={14}
          className={moving ? 'animate-spin motion-reduce:animate-none' : ''}
        />
      ) : (
        <>
          <Icon name="arrow-down" size={12} />
          <span>{state.behind}</span>
          <Icon name="arrow-up" size={12} />
          <span>{state.ahead}</span>
        </>
      )}
    </button>
  )
}

const MORE: Readonly<Record<string, (props: BranchRowProps) => void>> = {
  fetch: (props) => props.does({ op: 'fetch' }),
  pull: (props) => props.does({ op: 'pull' }),
  push: (props) => props.does({ op: 'push' }),
  amend: (props) => props.amend(),
  undo: (props) => props.does({ op: 'undo-commit' }),
  shape: (props) => props.setList(!props.list),
  refresh: (props) => props.refresh(),
}

function MoreMenu(props: BranchRowProps) {
  const { state, busy, list } = props
  const off = busy !== null
  const entries: ListEntry[] = [
    { id: 'fetch', label: 'Fetch', disabled: off || !state.remote, group: 'Remote' },
    { id: 'pull', label: 'Pull', disabled: off || state.upstream === null, group: 'Remote' },
    {
      id: 'push',
      label: 'Push',
      disabled: off || !state.remote || state.detached,
      group: 'Remote',
    },
    {
      id: 'amend',
      label: 'Amend Last Commit',
      disabled: off || state.lastCommit === null,
      group: 'Last commit',
    },
    {
      id: 'undo',
      label: 'Undo Last Commit',
      disabled: off || state.lastCommit === null,
      group: 'Last commit',
    },
    { id: 'shape', label: list ? 'View as Tree' : 'View as List', group: 'View' },
    { id: 'refresh', label: 'Refresh', group: 'View' },
  ]
  return (
    <Menu
      label="More Git Actions"
      align="end"
      side="bottom"
      fixed
      entries={entries}
      pick={(entry) => MORE[entry.id]?.(props)}
      trigger={(trigger) => (
        <button
          {...trigger}
          type="button"
          aria-label="More Git Actions"
          title="More Git Actions"
          className="lx-icon-button lx-icon-button-md shrink-0"
        >
          <Icon name="dots" />
        </button>
      )}
    />
  )
}

/** The new branch's name, typed in place of the row: Return makes it, Escape leaves it. */
function NameField(props: { readonly make: (name: string) => void; readonly leave: () => void }) {
  const [name, setName] = useState('')
  return (
    <input
      // oxlint-disable-next-line jsx-a11y/no-autofocus -- the field opens on the person's ask
      autoFocus
      value={name}
      aria-label="New branch name"
      placeholder="New branch name"
      onChange={(event) => setName(event.target.value)}
      onBlur={props.leave}
      onKeyDown={(event) => {
        if (event.key === 'Escape') props.leave()
        if (event.key === 'Enter' && name.trim() !== '') props.make(name.trim())
      }}
      className="lx-input h-7! min-w-0 flex-1 px-2! text-xs"
    />
  )
}

export function BranchRow(props: BranchRowProps) {
  const [naming, setNaming] = useState(false)
  return (
    <div className="flex min-w-0 items-center gap-0.5">
      {props.pickRepo === undefined ? null : (
        <RepoPicker
          repos={props.state.repos ?? []}
          at={props.state.at ?? ''}
          pick={props.pickRepo}
          off={props.busy !== null}
        />
      )}
      {naming ? (
        <NameField
          leave={() => setNaming(false)}
          make={(branch) => {
            setNaming(false)
            props.does({ op: 'new-branch', branch })
          }}
        />
      ) : (
        <BranchMenu {...props} name={() => setNaming(true)} />
      )}
      <SyncButton {...props} />
      <MoreMenu {...props} />
    </div>
  )
}
