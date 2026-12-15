/** Window landmarks. Native binds its controls at the named mounts, Web supplies React slots. */
import type { ReactNode, KeyboardEvent } from 'react'
const allViews = [
  { id: 'ss', panel: 'session-view', name: 'Sessions', view: 'sessions' },
  { id: 'sf', panel: 'files-view', name: 'Files', view: 'files' },
  { id: 'sv-git', panel: 'git-view', name: 'Git', view: 'git' },
] as const
export type View = (typeof allViews)[number]['view']

export function SidebarViews(props: {
  /** The views offered, in the side's order: one with nothing to show is left out. */
  offered: readonly View[]
  active: View
  choose: (view: View) => void
}) {
  const { active, choose } = props
  const views = allViews.filter((view) => props.offered.includes(view.view))
  function move(event: KeyboardEvent<HTMLDivElement>) {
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
      className="lx-side-switch"
      onKeyDown={move}
    >
      {views.map((view) => (
        <button
          key={view.id}
          id={view.id}
          type="button"
          role="tab"
          className="btn plain"
          aria-selected={view.view === active}
          aria-controls={view.panel}
          tabIndex={view.view === active ? 0 : -1}
          onClick={() => {
            if (view.view !== active) choose(view.view)
          }}
        >
          <span>{view.name}</span>
        </button>
      ))}
    </div>
  )
}

export function WindowBar(props: { lead?: ReactNode; search?: ReactNode; actions?: ReactNode }) {
  return (
    <div id="bar">
      <div id="lead">{props.lead ?? <nav id="cr" aria-label="Project and work session"></nav>}</div>
      <div id="sx">{props.search}</div>
      <div id="end">
        <div className="grp">
          {props.actions ?? (
            <>
              <button
                type="button"
                className="btn plain ico b"
                id="nt"
                title="Create"
                aria-label="Create"
                aria-haspopup="menu"
              ></button>
              <span className="b" id="ev" title="Show events">
                <svg viewBox="0 0 16 16">
                  <path d="M3 11c1-.9 1.5-2 1.5-4.3a3.5 3.5 0 0 1 7 0c0 2.3.5 3.4 1.5 4.3zM6.7 13.2a1.4 1.4 0 0 0 2.6 0" />
                </svg>
                <span className="d" hidden></span>
                <span className="wk" hidden></span>
              </span>
              <button
                type="button"
                className="btn plain ico b"
                id="mo"
                aria-label="More Window Actions"
                title="More Window Actions"
                aria-haspopup="menu"
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M3.5 8h.01M8 8h.01M12.5 8h.01" />
                </svg>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
/** A window with its bar and one page in its body, nothing else: what stands in a workspace's
 *  place while its machine cannot be reached. The workspace's own frame, drawn the same way. */
export function WindowPage(props: { readonly lead?: ReactNode; readonly children: ReactNode }) {
  return (
    <div className="lx-window">
      <WindowBar lead={props.lead} actions={<></>} />
      <div className="lx-window-body">
        <div className="lx-window-page">{props.children}</div>
      </div>
    </div>
  )
}

export function SideHead(props: { views?: ReactNode; fold?: ReactNode }) {
  return (
    <div id="sh" className="pane-seam">
      <div id="side-views" className="lx-side-views">
        {props.views}
      </div>
      {props.fold ?? (
        <span className="b" id="sc" title="Hide the sidebar">
          <svg viewBox="0 0 16 16">
            <path d="M4.5 3h7a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-7a2 2 0 0 1 -2 -2v-6a2 2 0 0 1 2 -2zM6.5 3v10" />
          </svg>
        </span>
      )}
    </div>
  )
}
export function StatusGroups(props: { start?: ReactNode; end?: ReactNode }) {
  return (
    <>
      <div className="st-side">
        {props.start ?? (
          <>
            <button
              type="button"
              className="btn plain ico b"
              id="cf"
              aria-label="Buy Us a Coffee"
              title="Buy Us a Coffee"
            ></button>
            <button
              type="button"
              className="btn plain ico b"
              id="sg"
              aria-label="Settings"
              title="Settings"
            ></button>
            <button type="button" className="st" id="stb" hidden></button>
            <button type="button" className="st" id="stc" hidden></button>
          </>
        )}
      </div>
      <div className="st-side">
        {props.end ?? (
          <>
            <div className="st-side" id="sp"></div>
            <button type="button" className="st" id="stw" hidden></button>
            <button
              type="button"
              className="st"
              id="stt"
              aria-label="Show Terminal"
              title="Show Terminal"
            ></button>
          </>
        )}
      </div>
    </>
  )
}
