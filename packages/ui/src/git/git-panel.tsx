/**
 * The Git panel, the side's Git view: the branch row, the message field and its commit button, and
 * the changes as a tree or a list. The page gives its project's Git as a port (`GitPort`: read the
 * state, run an operation; the runtime's `gitOf` over localixd answers it); the panel reads when it
 * comes into sight, after each operation, and each time `tick` changes (the project told a change),
 * dropping an answer older than the one it shows. An operation that failed, or a status that cannot
 * be read, is said as a toast (`toast/store.ts`), never a block in the panel. A project of several
 * repositories shows one, picked in the branch row; its files open at their paths in the project.
 * The message is kept per port while the panel is away.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import type { Failure, GitOp, State } from '@localix-code/view/git'
import { newer } from '@localix-code/view/git'

import type { MenuAsk } from '../controls/menu.tsx'
import { Menu } from '../controls/menu.tsx'
import { SkeletonBar, SkeletonRows } from '../controls/skeleton.tsx'
import { FileGlyph } from '../files/file-glyph.tsx'
import { useSaidOnce } from '../toast/said-once.ts'
import { showToast } from '../toast/store.ts'
import { GitView, type PickerProps } from './git-view.tsx'
import { commitOf, useGitEditing } from './git-view.tsx'
import { MachineWait } from '../home/machine-wait.tsx'

function Picker({ entries, css, children, off, label, title, openAsk }: PickerProps) {
  let divider = false
  const items = entries.flatMap((entry, i) => {
    if (!entry) return []
    if ('line' in entry) {
      divider = true
      return []
    }
    const divided = divider
    divider = false
    return [
      {
        id: String(i),
        label: entry.label,
        divided,
        disabled: entry.off ?? false,
        checked: entry.marked ?? false,
        ...(entry.detail ? { detail: entry.detail } : {}),
      },
    ]
  })
  return (
    <Menu
      label={label}
      fixed
      openAsk={openAsk}
      side="bottom"
      align={css.includes('git-more') ? 'end' : 'start'}
      entries={items}
      pick={({ id }) => {
        const entry = entries[Number(id)]
        if (entry && 'run' in entry) entry.run()
      }}
      trigger={(trigger) => (
        <button
          {...trigger}
          className={css}
          type="button"
          disabled={off}
          aria-label={label}
          title={title ?? label}
        >
          {children}
        </button>
      )}
    />
  )
}
/** A project's Git as the page gives it. */
export interface GitPort {
  /** Its state now, numbered `seq`; none while localixd is not reached (the panel keeps what it
   *  shows, and reads again once the project's watch says the connection came). */
  readonly read: (seq: number) => Promise<State | null>
  /** Runs `op`; none when it was done, else why not, worded for its toast. */
  readonly run: (op: GitOp) => Promise<Failure | null>
  /** Shows the project's repository at `folder` from the next read on (`State['repos']`). */
  readonly pick?: (folder: string) => void
}

export interface GitPanelProps {
  readonly git: GitPort
  readonly folder?: string
  /** The project's folder, absolute: a change's row drags as that file. */
  readonly root?: string
  /** Changes whenever the project told a change: the panel reads again. */
  readonly tick: unknown
  readonly openDiff: (path: string) => void
  readonly openFile?: (path: string) => void
  /** An ask to open the branch menu, as the composer's branch chip makes through the workspace. */
  readonly branchMenu?: MenuAsk | null | undefined
}

/** The busy word of an operation: its name, a whole-group one as its own. */
const busyOf = (op: GitOp): string => op.op.replace(/-all$/, '')

/** The state the panel shows, read again on `tick`, and the operations run through it. */
function useGit(git: GitPort, tick: unknown) {
  const [state, setState] = useState<State | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const seq = useRef(0)
  const read = useCallback(async () => {
    const next = await git.read(++seq.current)
    if (next !== null) setState((shown) => (newer(shown, next) ? next : shown))
  }, [git])
  useEffect(() => {
    void read()
  }, [read, tick])
  const does = useCallback(
    async (op: GitOp): Promise<boolean> => {
      setBusy(busyOf(op))
      const said = await git.run(op)
      setBusy(null)
      if (said !== null) showToast(toastOf(said), 'error')
      await read()
      return said === null
    },
    [git, read],
  )
  return { state, busy, does, read }
}

/** A failure as its toast says it: the title, Git's own line, and the hint where there is one. */
const toastOf = (failure: Failure): string =>
  [`${failure.title}${failure.line ? `: ${failure.line}` : ''}`, failure.hint]
    .filter(Boolean)
    .join('. ')

/** The panel while Git is first read: its branch's band and its changes' rows, as skeletons. */
function GitWaiting() {
  return (
    <MachineWait>
      <div aria-busy="true" aria-label="Git">
        <div className="side-band">
          <SkeletonBar width="40%" height={10} />
        </div>
        <SkeletonRows count={4} lines={1} />
      </div>
    </MachineWait>
  )
}

export function GitPanel(props: GitPanelProps) {
  const { git } = props
  const { state, busy, does, read } = useGit(git, props.tick)
  const { message, write, list, setList, committed } = useGitEditing(git, state?.at ?? '')
  // A status that could not be read is said once, not again at each read failing the same way.
  useSaidOnce(state?.error ? toastOf(state.error) : null)
  if (state === null) return <GitWaiting />
  const commit = (amend: boolean) => {
    const op = busy === null ? commitOf(state, message, amend) : null
    if (op === null) return
    void does(op).then((done) => {
      if (done) committed()
    })
  }

  return (
    <GitView
      {...props}
      key={state.at ?? ''}
      state={state}
      Picker={Picker}
      message={message}
      write={write}
      commit={commit}
      busy={busy}
      list={list}
      does={(op) => void does(op)}
      refresh={() => void read()}
      openFile={(path) =>
        (props.openFile ?? props.openDiff)(state.at ? `${state.at}/${path}` : path)
      }
      picture={(_, path, folder, open) => <FileGlyph name={path} folder={folder} open={open} />}
      setList={setList}
      {...(git.pick
        ? {
            pickRepo: (folder: string) => {
              git.pick?.(folder)
              void read()
            },
          }
        : {})}
    />
  )
}
