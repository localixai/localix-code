/** The Git view's branch row: the repository picked (when the project holds several), the branch
and its menu, the sync or Publish button, and More. The names are the pages' sideways row
(`across`): in a narrow side they scroll whole, never cut, while the sync and More keep their
place at the row's end. */
import { useState } from 'react'
import type { MenuAsk } from '../controls/menu.tsx'
import { Glyph } from './git-glyphs.tsx'
import { DOING, NETWORK, syncing, type State, type GitOp } from '@localix-code/view/git'
import { Picker, type Choice } from './picker.tsx'
import { RepoPicker } from './repo-picker.tsx'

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

type Props = {
  state: State
  busy: string | null
  does: (op: GitOp) => void
  list: boolean
  setList: (list: boolean) => void
  refresh: () => void
  amend: () => void
  pickRepo?: (folder: string) => void
  /** An ask to open the branch menu: the composer's branch chip, through the workspace. */
  branchMenu?: MenuAsk | null | undefined
}
export function BranchRow(props: Props) {
  const { state, busy, does } = props
  const [naming, setNaming] = useState(false)
  const name = state.detached ? `Detached at ${state.head ?? ''}` : (state.branch ?? 'No Branch')
  const doing = state.operation ? DOING[state.operation] : null
  const off = !!busy
  const branches: Choice[] = [
    ...state.branches.map((branch) => ({
      label: branch.name,
      marked: branch.current,
      run: () => {
        if (!branch.current) does({ op: 'checkout', branch: branch.name })
      },
    })),
    state.branches.length ? { line: true as const } : null,
    { label: 'New Branch…', run: () => setNaming(true) },
  ]
  return (
    <div className="git-branch-row side-band">
      <div className="git-names across">
        <RepoPicker {...props} />
        {naming ? (
          <NameField
            leave={() => setNaming(false)}
            make={(branch) => {
              setNaming(false)
              does({ op: 'new-branch', branch })
            }}
          />
        ) : (
          <Picker
            css="btn plain git-branch"
            off={off}
            label={name}
            title={doing ? `${name}, ${doing.toLowerCase()}` : name}
            entries={branches}
            openAsk={props.branchMenu}
          >
            <Glyph name="branch" />
            <span className="git-branch-name">{name}</span>
            {doing && <span className="git-branch-doing">{doing}</span>}
          </Picker>
        )}
      </div>
      <Network {...props} />
      <button
        type="button"
        className="btn plain ico git-view-mode"
        aria-label={props.list ? 'View as Tree' : 'View as List'}
        title={props.list ? 'View as Tree' : 'View as List'}
        onClick={() => props.setList(!props.list)}
      >
        <Glyph name={props.list ? 'tree' : 'list'} />
      </button>
      <Picker label="More Git Actions" entries={moreActions(props)} css="btn plain ico git-more">
        <Glyph name="more" />
      </Picker>
    </div>
  )
}

function moreActions({ state, busy, does, list, setList, refresh, amend }: Props): Choice[] {
  const off = !!busy
  return [
    { label: 'Fetch', off: off || !state.remote, run: () => does({ op: 'fetch' }) },
    { label: 'Pull', off: off || !state.upstream, run: () => does({ op: 'pull' }) },
    {
      label: 'Push',
      off: off || !state.remote || state.detached,
      run: () => does({ op: 'push' }),
    },
    { line: true },
    { label: 'Amend Last Commit…', off: off || !state.lastCommit, run: amend },
    {
      label: 'Undo Last Commit',
      off: off || !state.lastCommit,
      run: () => does({ op: 'undo-commit' }),
    },
    { line: true },
    { label: list ? 'View as Tree' : 'View as List', run: () => setList(!list) },
    { label: 'Refresh', run: refresh },
  ]
}
function Network({ state, busy, does }: Props) {
  const off = !!busy
  const sync = state.upstream ? syncing(state) : null
  const moving = !!busy && NETWORK.has(busy)
  const behind = state.behind > 0
  const ahead = state.ahead > 0
  return sync ? (
    <button
      type="button"
      className="btn plain git-sync"
      disabled={off}
      aria-busy={moving || undefined}
      aria-label={sync.name}
      title={sync.name}
      onClick={() => does({ op: sync.op })}
    >
      {moving ? (
        <Glyph name="sync" className="glyph git-turning" />
      ) : behind || ahead ? (
        <>
          {behind && (
            <span className="git-sync-count">
              <Glyph name="pull" />
              <span>{state.behind}</span>
            </span>
          )}
          {ahead && (
            <span className="git-sync-count">
              <Glyph name="push" />
              <span>{state.ahead}</span>
            </span>
          )}
        </>
      ) : (
        <Glyph name="sync" />
      )}
    </button>
  ) : state.remote && !state.detached ? (
    <button
      type="button"
      className="btn plain git-sync"
      disabled={off}
      aria-busy={busy === 'push' || undefined}
      title="Publish the branch"
      onClick={() => does({ op: 'push' })}
    >
      <Glyph
        name={busy === 'push' ? 'sync' : 'publish'}
        className={busy === 'push' ? 'glyph git-turning' : 'glyph'}
      />
      <span>Publish</span>
    </button>
  ) : null
}
