/**
 * A window with no project: the one thing to do is to choose one, on every host. Every session
 * runs in a project (its agent works in its folder), so before one is open there is no session
 * list, no terminal and no composer; the window shows only this (TERM-124). Under the lab's mark:
 * the machine it is on, Open Folder… with its keys where the host opens folders, and the
 * machine's recent projects, pinned first, each with its folder and when it was last opened,
 * opened with one press. A search field stands over them once there are more than a few. With no
 * machine in use there is nothing to open a folder on: it says so and offers the machines (and
 * adding one, where the host can); while the machine is reached it says that, and waits.
 */
import type { ProjectRow } from '@localix-code/contracts'
import { useState } from 'react'

import { useCan } from '../abilities.tsx'
import { StartList } from '../controls/start-list.tsx'
import type { Start } from '../controls/start-list.tsx'
import { useHost } from '../host.tsx'
import { Codicon, Icon } from '../icons/icon.tsx'
import { useSlots } from '../slots.tsx'
import { keyWords } from '../workspace/keys.ts'
import { ago } from './app-updates.ts'

/** From how many projects the list offers its search. */
const SEARCH_FROM = 7

const glyph = (name: 'folder' | 'new-folder') => (
  <Codicon name={name} size={16} className="lx-start-glyph" />
)

/** A folder as a person reads it: the home folder as `~`. */
const shortPath = (path: string, home: string | null): string =>
  home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path

/** A text as the search compares it: no case, no accents. */
const fold = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

/** The projects whose name or folder holds every word of `query`. */
function matching(projects: readonly ProjectRow[], query: string): readonly ProjectRow[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return projects
  return projects.filter((project) => {
    const text = fold(`${project.name} ${project.path}`)
    return words.every((word) => text.includes(word))
  })
}

/** How the window stands with its machine: in use, being reached, or none in use. */
export type Reach = 'ready' | 'starting' | 'none'

/** The chooser's middle while there is no machine to open a project on. */
function NoMachine(props: {
  readonly reach: 'starting' | 'none'
  readonly machine: string | null
}) {
  const { places, machines } = useSlots()
  if (props.reach === 'starting')
    return (
      <p className="lx-quiet lx-project-chooser-none" aria-busy="true">
        {props.machine ? `Connecting to ${props.machine}…` : 'Connecting…'}
      </p>
    )
  const starts: Start[] = [
    ...(places
      ? [
          {
            id: 'machines',
            label: 'Choose a Machine…',
            glyph: glyph('folder'),
            run: () => places.page('machines'),
          },
        ]
      : []),
    ...(machines?.add
      ? [{ id: 'add', label: 'Add a Machine…', glyph: glyph('new-folder'), run: machines.add }]
      : []),
  ]
  return (
    <>
      <p className="lx-quiet lx-project-chooser-none">
        No machine is in use. A project opens on a machine.
      </p>
      {starts.length > 0 ? <StartList label="Choose a machine" starts={starts} /> : null}
    </>
  )
}

export function NoFolder(props: {
  readonly projects: readonly ProjectRow[]
  /** How the window stands with its machine; in use where not said. */
  readonly reach?: Reach
  /** The machine's home folder, where it said it. */
  readonly home?: string | null
  /** The machine the window is on, as it names itself. */
  readonly machine?: string | null
}) {
  const host = useHost()
  const opens = useCan('folder.open')
  const { openProject } = useSlots()
  const [query, setQuery] = useState('')
  const now = Date.now()
  const home = props.home ?? null
  const listed = openProject ? matching(props.projects, query) : []
  const projects: Start[] = listed.map((project) => ({
    id: project.path,
    label: project.name,
    detail: shortPath(project.path, home),
    aside: ago(project.openedAt, now),
    glyph: glyph('folder'),
    run: () => openProject?.(project.path),
  }))
  const open: Start = {
    id: 'open-folder',
    label: 'Open Folder…',
    glyph: glyph('new-folder'),
    chord: keyWords('open-folder'),
    run: () => host.post({ type: 'folder.open' }),
  }
  const recent = openProject !== undefined && props.projects.length > 0
  const reach = props.reach ?? 'ready'
  if (reach !== 'ready')
    return (
      <div className="lx-project-chooser">
        <header className="lx-project-chooser-head">
          <span className="lx-empty-mark" aria-hidden="true" />
          <h1 className="lx-project-chooser-title">Open a Project</h1>
        </header>
        <NoMachine reach={reach} machine={props.machine ?? null} />
      </div>
    )
  return (
    <div className="lx-project-chooser">
      <header className="lx-project-chooser-head">
        <span className="lx-empty-mark" aria-hidden="true" />
        <h1 className="lx-project-chooser-title">Open a Project</h1>
        {props.machine ? <p className="lx-project-chooser-said">On {props.machine}</p> : null}
      </header>
      {opens ? <StartList label="Open a folder" starts={[open]} /> : null}
      {recent ? (
        <section className="lx-project-chooser-recent" aria-label="Recent projects">
          <h2 className="lx-project-chooser-label">Recent</h2>
          {props.projects.length >= SEARCH_FROM ? (
            <label className="lx-search">
              <Icon name="search" />
              <input
                type="search"
                value={query}
                placeholder="Search projects"
                aria-label="Search projects"
                spellCheck={false}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => (event.key === 'Escape' && query ? setQuery('') : undefined)}
              />
            </label>
          ) : null}
          {projects.length > 0 ? (
            <StartList label="Open a project" starts={projects} />
          ) : (
            <p className="lx-quiet lx-project-chooser-none">No project matches.</p>
          )}
        </section>
      ) : (
        <p className="lx-quiet lx-project-chooser-none">The projects you open show here.</p>
      )}
    </div>
  )
}
