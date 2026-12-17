/**
 * A Settings section's head (TERM-137): its title and its line at the top of the section; once a
 * page inside it is open (a machine, its Log), the way down in their place, "Machines › This Mac ›
 * Log", each step above the last a way back to it and Back one step up (the ui's `CrumbPath`), so
 * a page deep in a section has no second head over its own and keeps the height for what it holds.
 * Where a panel's own head says the way down, the section is headed by the page shown alone.
 */
import { CrumbPath } from '../controls/crumb-path.tsx'
import type { CrumbStep } from '../controls/crumb-path.tsx'
import type { PanelHead } from './panel-head.tsx'

/** The section, then each page down to the one shown; a step above the last goes back to it by
 *  the back of the step under it. */
function sectionPath(title: string, path: readonly PanelHead[]): CrumbStep[] {
  return [title, ...path.map((step) => step.title)].map((label, at) => ({
    key: `step-${at}`,
    label,
    go: path[at]?.back ?? null,
  }))
}

export function SectionHead(props: {
  readonly title: string
  readonly lead: string
  readonly path: readonly PanelHead[]
  /** The page shown inside, where a panel's head says the way down: the section is headed by it
   *  alone (a computer's page by the computer), never by the list's title and line. */
  readonly page?: string | null
}) {
  const { title, path } = props
  if (props.page)
    return (
      <header className="lx-prefs-head">
        <h1 className="lx-prefs-title">{props.page}</h1>
      </header>
    )
  if (path.length === 0)
    return (
      <header className="lx-prefs-head">
        <h1 className="lx-prefs-title">{title}</h1>
        <p className="lx-prefs-lead">{props.lead}</p>
      </header>
    )
  return (
    <header className="lx-prefs-head" data-path="">
      <CrumbPath
        steps={sectionPath(title, path)}
        back={path.at(-1)?.back ?? null}
        label={`Where ${title} stands`}
      />
    </header>
  )
}
