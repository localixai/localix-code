//! The Git view's branch row: the repository picked (when the project holds several), the branch
//! and its menu, the sync or Publish button, and More. The names are the pages' sideways row
//! (`across`): in a narrow side they scroll whole, never cut, while the sync and More keep their
//! place at the row's end.
import React, { useEffect, useRef } from 'react'
import { Glyph } from './git-glyphs'
import type { State } from './git-model'

export type Op = Record<string, unknown> & { op: string }

const DOING: Record<string, string> = {
  merge: 'Merging', rebase: 'Rebasing', 'cherry-pick': 'Cherry-Picking', revert: 'Reverting',
}
const NETWORK = new Set(['fetch', 'pull', 'push'])

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

// What the sync button does: pull what is behind first, else push what is ahead, else fetch.
function syncing(state: State): { op: Op; name: string } {
  if (state.behind) return { op: { op: 'pull' }, name: `Pull ${plural(state.behind, 'Commit')}` }
  if (state.ahead) return { op: { op: 'push' }, name: `Push ${plural(state.ahead, 'Commit')}` }
  return { op: { op: 'fetch' }, name: 'Fetch' }
}

export function BranchRow({ state, busy, does, list, setList, refresh, amend, picker }: {
  state: State; busy: string | null; does: (op: Op) => void; list: boolean
  setList: (list: boolean) => void; refresh: () => void; amend: () => void
  picker?: React.ReactNode
}) {
  const name = state.detached ? `Detached at ${state.head ?? ''}` : state.branch ?? 'No Branch'
  const doing = state.operation ? DOING[state.operation] : null
  const off = !!busy
  function branches(event: React.MouseEvent<HTMLButtonElement>) {
    menuUnder(event.currentTarget, [
      ...state.branches.slice(0, 30).map((branch) => ({
        label: branch.name, marked: branch.current,
        run: () => { if (!branch.current) does({ op: 'checkout', branch: branch.name }) },
      })),
      state.branches.length ? { line: true as const } : null,
      { label: 'New Branch…', run: () => does({ op: 'new-branch' }) },
    ])
  }
  function more(event: React.MouseEvent<HTMLButtonElement>) {
    menuUnder(event.currentTarget, [
      { label: 'Fetch', off: off || !state.remote, run: () => does({ op: 'fetch' }) },
      { label: 'Pull', off: off || !state.upstream, run: () => does({ op: 'pull' }) },
      { label: 'Push', off: off || !state.remote || state.detached, run: () => does({ op: 'push' }) },
      { line: true },
      { label: 'Amend Last Commit…', off: off || !state.lastCommit, run: amend },
      { label: 'Undo Last Commit', off: off || !state.lastCommit, run: () => does({ op: 'undo-commit' }) },
      { line: true },
      { label: list ? 'View as Tree' : 'View as List', run: () => setList(!list) },
      { label: 'Refresh', run: refresh },
    ])
  }
  const sync = state.upstream ? syncing(state) : null
  const moving = !!busy && NETWORK.has(busy)
  const names = useRef<HTMLDivElement>(null)
  useEffect(() => names.current ? observeAcross(names.current) : undefined, [])
  return <div className="git-branch-row side-band">
    <div ref={names} className="git-names across">
      {picker}
      <button type="button" className="btn plain git-branch" aria-haspopup="menu" disabled={off}
        title={doing ? `${name}, ${doing.toLowerCase()}` : name} onClick={branches}>
        <Glyph name="branch" />
        <span className="git-branch-name">{name}</span>
        {doing && <span className="git-branch-doing">{doing}</span>}
      </button>
    </div>
    {sync ? <button type="button" className="btn plain git-sync" disabled={off} aria-busy={moving || undefined}
      aria-label={sync.name} title={sync.name} onClick={() => does(sync.op)}>
      {moving ? <Glyph name="sync" className="glyph git-turning" />
        : state.ahead || state.behind ? <>
          <Glyph name="pull" /><span>{state.behind}</span><Glyph name="push" /><span>{state.ahead}</span>
        </> : <Glyph name="sync" />}
    </button> : state.remote && !state.detached ? <button type="button" className="btn plain git-sync" disabled={off}
      aria-busy={busy === 'push' || undefined} title="Publish the branch" onClick={() => does({ op: 'push' })}>
      <Glyph name={busy === 'push' ? 'sync' : 'publish'} className={busy === 'push' ? 'glyph git-turning' : 'glyph'} />
      <span>Publish</span>
    </button> : null}
    <button type="button" className="btn plain ico git-more" aria-haspopup="menu" aria-label="More Git Actions"
      title="More Git Actions" onClick={more}><Glyph name="more" /></button>
  </div>
}
