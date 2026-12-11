//! The sidebar's views, with a single keyboard stop and equally sized segments.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'

const views = [
  { id: 'ss', panel: 'session-view', name: 'Sessions', view: 'sessions' },
  { id: 'sf', panel: 'files-view', name: 'Files', view: 'files' },
  { id: 'sv-git', panel: 'git-view', name: 'Git', view: 'git' },
] as const
export type View = (typeof views)[number]['view']

function SidebarViews({ active, choose }: { active: View; choose: (view: View) => void }) {
  function move(event: React.KeyboardEvent<HTMLDivElement>) {
    const from = views.findIndex(({ id }) => id === (event.target as HTMLElement).id)
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    const index =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? views.length - 1
          : step
            ? (from + step + views.length) % views.length
            : -1
    const next = views[index]
    if (!next || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.querySelector<HTMLButtonElement>(`#${next.id}`)?.focus()
    if (next.view !== active) choose(next.view)
  }
  return (
    <div
      id="side-segments"
      role="tablist"
      aria-label="Sidebar views"
      className="tw:grid tw:grid-cols-3 tw:gap-1"
      onKeyDown={move}
    >
      {views.map((view) => (
        <button
          key={view.id}
          id={view.id}
          type="button"
          role="tab"
          className="btn plain tw:min-w-0 tw:justify-center"
          aria-selected={view.view === active}
          aria-controls={view.panel}
          tabIndex={view.view === active ? 0 : -1}
          onClick={() => {
            if (view.view !== active) choose(view.view)
          }}
        >
          <span className="tw:truncate">{view.name}</span>
        </button>
      ))}
    </div>
  )
}

export function mountSidebarViews(node: HTMLElement, choose: (view: View) => void) {
  const root = createRoot(node)
  let shown: View | undefined
  function show(active: View) {
    if (active === shown) return
    shown = active
    flushSync(() => root.render(<SidebarViews active={active} choose={choose} />))
  }
  show('sessions')
  return show
}
