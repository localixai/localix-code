/** The Git view of a project. Desktop supplies the system menu and pictures, Web its page controls. */
import { useMemo, useRef, useState } from 'react'
import type { GitOp, Row, State } from '@localix-code/view/git'
import { byKind, hasCommit, rows as rowsOf, target } from '@localix-code/view/git'
import type { BandPort } from './band.ts'
import { BranchRow } from './branch-row.tsx'
import { ChangeTree, type Ask, type Picture } from './change-tree.tsx'
import { CommitBox } from './commit-box.tsx'
import { RepoPicker } from './repo-picker.tsx'
export { useGitEditing } from './editing.ts'
export { commitOf } from './commit-box.tsx'
export type { PickerProps } from './band.ts'
/** A path in the repository shown, as the project names it: under its folder. */
const inProject = (state: State, path: string): string =>
  state.at === undefined || state.at === '' ? path : `${state.at}/${path}`

/** The operation a row's ask stands for: its file, its folder or its whole group. */
function opOf(what: 'stage' | 'unstage' | 'discard', row: Row, state: State): GitOp {
  const one = (path: string): GitOp => ({ op: what, paths: [path] })
  return byKind<GitOp>(row, {
    file: (file) => one(file.entry.path),
    folder: (folder) => one(folder.path),
    group: (group) =>
      group.group === 'conflicts'
        ? { op: what, paths: state.conflicts.map((entry) => entry.path) }
        : { op: `${what}-all` },
  })
}

function Changes(props: {
  readonly state: State
  readonly root?: string | undefined
  readonly list: boolean
  readonly picture: Picture
  readonly busy: boolean
  readonly does: (op: GitOp) => void
  readonly openDiff: (path: string) => void
  readonly openFile: (path: string) => void
}) {
  const { state, list } = props
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())
  const [pick, setPick] = useState<string | null>(null)
  const rows = useMemo(() => rowsOf(state, list, closed), [state, list, closed])
  const last = useRef(0)
  const at = rows.findIndex((row) => row.key === pick)
  if (at >= 0) last.current = at
  const selected =
    at >= 0 || pick === null ? pick : (rows[Math.min(last.current, rows.length - 1)]?.key ?? null)
  const ask = (what: Ask, row: Row) => {
    if (what === 'toggle') {
      const next = new Set(closed)
      if (!next.delete(row.key)) next.add(row.key)
      setClosed(next)
      return
    }
    if (what === 'diff' || what === 'open') {
      const path = target(row)
      if (path !== null) (what === 'diff' ? props.openDiff : props.openFile)(path)
      return
    }
    props.does(opOf(what, row, state))
  }
  if (state.conflicts.length + state.staged.length + state.changes.length === 0) {
    return (
      <p className="empty" role="status">
        No changes
      </p>
    )
  }
  return (
    <ChangeTree
      rows={rows}
      picture={props.picture}
      list={list}
      pick={selected}
      setPick={setPick}
      ask={ask}
      busy={props.busy}
      more={state.more}
      root={props.root}
      at={state.at}
    />
  )
}

interface GitViewProps extends BandPort {
  readonly state: State | null
  /** The project's folder, absolute: a change's row drags as that file. */
  readonly root?: string | undefined
  readonly busy: string | null
  readonly refresh: () => void
  readonly does: (op: GitOp) => void
  readonly openFile: (path: string) => void
  readonly openDiff: (path: string) => void
  readonly picture: Picture
  readonly message: string
  readonly write: (value: string) => void
  readonly commit: (amend: boolean) => void
  readonly list: boolean
  readonly setList: (next: boolean) => void
}

export function GitView(props: GitViewProps) {
  const { state, busy, commit, does, list } = props
  if (!state || state.repo === 'none' || state.repo === 'no-git') {
    const words = !state
      ? 'No Project Open'
      : state.repo === 'none'
        ? 'No Git Repository'
        : 'Git is not installed'
    return (
      <div className="lx-git git-body">
        <div className="side-band">{state && <RepoPicker {...props} state={state} />}</div>
        <div className="git-quiet">
          <p className="empty" role="status">
            {words}
          </p>
          {state?.repo === 'none' && (
            <button
              type="button"
              className="btn git-init"
              disabled={!!busy}
              onClick={() => does({ op: 'init' })}
            >
              Initialize Repository
            </button>
          )}
        </div>
      </div>
    )
  }
  return (
    <div
      className="lx-git git-body"
      onKeyDown={(event) => {
        if (
          !event.defaultPrevented &&
          event.metaKey &&
          event.key === 'Enter' &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault()
          commit(event.shiftKey)
        }
      }}
    >
      <BranchRow {...props} state={state} amend={() => commit(true)} />
      {(hasCommit(state) || state.changes.length > 0) && <CommitBox {...props} state={state} />}
      <Changes
        state={state}
        root={props.root}
        list={list}
        picture={props.picture}
        busy={busy !== null}
        does={does}
        openFile={props.openFile}
        openDiff={(path) => props.openDiff(inProject(state, path))}
      />
    </div>
  )
}
