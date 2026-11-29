//! A read-only Git view in the sidebar, scoped to the open project.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { ChangeTree, type Entry } from './change-tree'

type Snapshot = { branch: string; changed: number; entries: Entry[] }

function GitView({ pending, status, project, refresh, diff, picture }: {
  pending: boolean; status: Snapshot | null; project: string; refresh: () => void
  diff: (path: string) => void; picture: (name: string) => string | null
}) {
  const message = !project ? 'No Project Open' : pending && !status ? 'Reading Git Status…' :
    !status ? 'No Git Status Available' : !status.changed ? 'No Changes' : null
  return <>
    <div className="git-head tw:flex tw:items-center tw:gap-1">
      <span className="tw:truncate" title={status?.branch}>{status?.branch || 'Git'}</span>
      <button type="button" className="btn plain ico tw:ml-auto" disabled={!project || pending}
        aria-label="Refresh Git Status" title="Refresh Git Status" onClick={refresh}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M12.6 8.2a4.6 4.6 0 1 1-1.4-3.5M12.6 3.2v2.6H10" /></svg>
      </button>
    </div>
    {message && <p className="git-empty" role="status">{message}</p>}
    {!!status?.entries.length && <ChangeTree key={project} entries={status.entries} changed={status.changed} diff={diff} picture={picture} />}
  </>
}

export function mountGit(node: HTMLElement, request: () => void, diff: (path: string) => void,
  picture: (name: string) => string | null = () => null) {
  let root: ReturnType<typeof createRoot> | undefined
  let project = '', shown = false, pending = false
  let status: Snapshot | null = null
  function paint() {
    if (!shown) return
    root ??= createRoot(node)
    flushSync(() => root?.render(<GitView pending={pending} status={status} project={project} refresh={refresh} diff={diff} picture={picture} />))
  }
  function refresh() {
    if (!project || pending) return
    pending = true
    paint()
    request()
  }
  return {
    repaint: paint,
    visible(next: boolean) {
      if (next === shown) return
      shown = next
      if (shown) { paint(); refresh() }
    },
    project(next: string) {
      if (project === next) return
      project = next
      status = null
      pending = false
      if (shown && project) refresh()
      else paint()
    },
    tell(key: string, next: Snapshot | null) {
      if (key !== project || !pending) return
      status = next
      pending = false
      paint()
    },
  }
}

Object.assign(window, { mountGit })
