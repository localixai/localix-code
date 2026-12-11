/**
 * The Git panel, the side's Git view as the desktop's: the branch row, the message field and its
 * commit button, the last operation's failure, and the changes as a tree or a list. The page
 * gives its project's Git as a port (`GitPort`: read the state, run an operation; the runtime's
 * `gitOf` over localixd answers it); the panel reads when it comes into sight, after each
 * operation, and each time `tick` changes (the project told a change), dropping an answer older
 * than the one it shows. A project of several repositories shows one, picked in the branch row;
 * its files open at their paths in the project. The message is kept per port while the panel is away.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { Failure, GitOp, Row, State } from '@localix-code/view/git'
import { byKind, hasCommit, newer, rows as rowsOf, target } from '@localix-code/view/git'

import { Button } from '../controls/button.tsx'
import { BranchRow } from './branch-row.tsx'
import type { Ask } from './change-tree.tsx'
import { ChangeTree } from './change-tree.tsx'
import { CommitBox, commitOf, FailureBlock } from './commit-box.tsx'

/** A project's Git as the page gives it. */
export interface GitPort {
  /** Its state now, numbered `seq`. */
  readonly read: (seq: number) => Promise<State>
  /** Runs `op`; none when it was done, else why not, worded for the failure block. */
  readonly run: (op: GitOp) => Promise<Failure | null>
  /** Shows the project's repository at `folder` from the next read on (`State['repos']`). */
  readonly pick?: (folder: string) => void
}

export interface GitPanelProps {
  readonly git: GitPort
  /** Changes whenever the project told a change: the panel reads again. */
  readonly tick: unknown
  readonly openDiff: (path: string) => void
  readonly openFile?: (path: string) => void
}

const drafts = new WeakMap<GitPort, string>()
const LIST = 'localix.git.list'
const storedList = (): boolean => {
  try {
    return globalThis.localStorage?.getItem(LIST) === '1'
  } catch {
    return false
  }
}
const storeList = (list: boolean): void => {
  try {
    globalThis.localStorage?.setItem(LIST, list ? '1' : '0')
  } catch {
    // The page's storage is off: the shape lasts as long as the panel.
  }
}

/** The busy word of an operation: its name, a whole-group one as its own. */
const busyOf = (op: GitOp): string => op.op.replace(/-all$/, '')

/** The state the panel shows, read again on `tick`, and the operations run through it. */
function useGit(git: GitPort, tick: unknown) {
  const [state, setState] = useState<State | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const seq = useRef(0)
  const read = useCallback(async () => {
    const next = await git.read(++seq.current)
    setState((shown) => (newer(shown, next) ? next : shown))
  }, [git])
  useEffect(() => {
    void read()
  }, [read, tick])
  const does = useCallback(
    async (op: GitOp): Promise<boolean> => {
      setFailure(null)
      setBusy(busyOf(op))
      const said = await git.run(op)
      setBusy(null)
      setFailure(said)
      await read()
      return said === null
    },
    [git, read],
  )
  return { state, busy, failure, dismiss: () => setFailure(null), does, read }
}

const QUIET = 'm-0 px-2 py-3 text-sm text-text-faint'

/** A path in the repository shown, as the project names it: under its folder. */
const inProject = (state: State, path: string): string =>
  state.at === undefined || state.at === '' ? path : `${state.at}/${path}`

function Quiet(props: { readonly words: string; readonly init?: () => void }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <p className={QUIET} role="status">
        {props.words}
      </p>
      {props.init === undefined ? null : (
        <Button look="quiet" icon="branch" onClick={props.init} className="mx-2">
          Initialize Repository
        </Button>
      )}
    </div>
  )
}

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
  readonly list: boolean
  readonly busy: boolean
  readonly does: (op: GitOp) => void
  readonly openDiff: (path: string) => void
  readonly openFile: (path: string) => void
}) {
  const { state, list } = props
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())
  const [pick, setPick] = useState<string | null>(null)
  const rows = useMemo(() => rowsOf(state, list, closed), [state, list, closed])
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
      <p className={QUIET} role="status">
        No changes
      </p>
    )
  }
  return (
    <ChangeTree
      rows={rows}
      pick={pick}
      setPick={setPick}
      ask={ask}
      busy={props.busy}
      more={state.more}
    />
  )
}

export function GitPanel(props: GitPanelProps) {
  const { git } = props
  const { state, busy, failure, dismiss, does, read } = useGit(git, props.tick)
  const [message, setMessage] = useState(() => drafts.get(git) ?? '')
  const [list, setListed] = useState(storedList)
  // A failure the state itself carries (its status could not be read) stays shut once dismissed.
  const [hidden, setHidden] = useState<Failure | null>(null)
  if (state === null) return null
  if (state.repo === 'none') {
    return <Quiet words="No Git repository" init={() => void does({ op: 'init' })} />
  }
  if (state.repo === 'no-git') return <Quiet words="Git is not installed" />
  const write = (text: string) => {
    drafts.set(git, text)
    setMessage(text)
  }
  const commit = (amend: boolean) => {
    const op = busy === null ? commitOf(state, message, amend) : null
    if (op === null) return
    void does(op).then((done) => {
      if (done) write('')
    })
  }
  const shown = failure ?? (state.error === hidden ? null : state.error)
  return (
    <div className="flex flex-col gap-2 pb-2">
      <BranchRow
        state={state}
        busy={busy}
        does={(op) => void does(op)}
        list={list}
        setList={(next) => {
          storeList(next)
          setListed(next)
        }}
        amend={() => commit(true)}
        refresh={() => void read()}
        {...(git.pick === undefined
          ? {}
          : {
              pickRepo: (folder: string) => {
                git.pick?.(folder)
                void read()
              },
            })}
      />
      {hasCommit(state) ? (
        <CommitBox state={state} message={message} write={write} commit={commit} busy={busy} />
      ) : null}
      {shown === null ? null : (
        <FailureBlock
          failure={shown}
          close={() => {
            dismiss()
            setHidden(state.error)
          }}
        />
      )}
      <Changes
        state={state}
        list={list}
        busy={busy !== null}
        does={(op) => void does(op)}
        openDiff={(path) => props.openDiff(inProject(state, path))}
        openFile={(path) => (props.openFile ?? props.openDiff)(inProject(state, path))}
      />
    </div>
  )
}
