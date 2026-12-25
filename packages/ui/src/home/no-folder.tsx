/**
 * A window with no project: the one thing to do is to choose one, on every host. Every session
 * runs in a project (its agent works in its folder), so before one is open there is no terminal
 * and no composer; the side lists every project's chats, and the middle is this (TERM-124). Under the lab's mark:
 * the machine it is on, Open Folder… with its keys where the host opens folders, and the
 * machine's recent projects, pinned first, each with its folder and when it was last opened,
 * opened with one press. A search field stands over them once there are more than a few. With no
 * machine in use there is nothing to open a folder on: it says so and offers the machines (and
 * adding one, where the host can); where no project was ever opened, the choice is the last step of a
 * start, one act on its screen; while the machine is reached the chooser stands as it will,
 * its recent rows waiting as skeletons (`docs/ui.md`, Waiting: structure first). A machine that
 * cannot answer (remote access off, offline) leads with that state and its one thing to do.
 */
import type { ProjectRow } from '@localix-code/contracts'
import { useState } from 'react'

import { useCan } from '../abilities.tsx'
import { Button } from '../controls/button.tsx'
import { StartList, StartListWaiting } from '../controls/start-list.tsx'
import type { Start } from '../controls/start-list.tsx'
import { useHost } from '../host.tsx'
import { StartScreen } from '../first-run/start-screen.tsx'
import { Codicon, Icon } from '../icons/icon.tsx'
import { fold } from '../lib/fold.ts'
import { matchesQuery } from '../lib/paths.ts'
import { useSlots } from '../slots.tsx'
import { keyWords } from '../workspace/keys.ts'
import { ago } from './app-updates.ts'
import { SearchField } from '../controls/fields.tsx'
import { MachineWait, useComputerAway } from './machine-wait.tsx'

/** From how many projects the list offers its search. */
const SEARCH_FROM = 7

const glyph = (name: 'folder' | 'new-folder') => (
  <Codicon name={name} size={16} className="lx-start-glyph" />
)

/** A folder as a person reads it: the home folder as `~`. */
const shortPath = (path: string, home: string | null): string =>
  home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path

/** The projects whose name or folder holds every word of `query`. */
const matching = (projects: readonly ProjectRow[], query: string): readonly ProjectRow[] =>
  projects.filter((project) => matchesQuery(fold(query), fold(`${project.name} ${project.path}`)))

/** How the window stands with its machine: in use, being reached, or none in use. */
export type Reach = 'ready' | 'starting' | 'none'

/** The chooser's middle while there is no machine to open a project on. */
function NoMachine() {
  const { places, machines } = useSlots()
  const starts: Start[] = [
    ...(places
      ? [
          {
            id: 'machines',
            label: 'Choose a Computer…',
            glyph: glyph('folder'),
            run: () => places.page('machines'),
          },
        ]
      : []),
    ...(machines?.add
      ? [{ id: 'add', label: 'Add a Computer…', glyph: glyph('new-folder'), run: machines.add }]
      : []),
  ]
  return (
    <>
      <p className="lx-quiet lx-project-chooser-none">
        No computer is in use. A project opens on a computer.
      </p>
      {starts.length > 0 ? <StartList label="Choose a computer" starts={starts} /> : null}
    </>
  )
}

/** The chooser's head: the lab's mark, what to do, and the machine it is on where named. */
function Head({ machine }: { readonly machine?: string | null | undefined }) {
  return (
    <header className="lx-project-chooser-head">
      <span className="lx-empty-mark" aria-hidden="true" />
      <h1 className="lx-project-chooser-title">Open a Project</h1>
      {machine ? <p className="lx-project-chooser-said">On {machine}</p> : null}
    </header>
  )
}

/** The last step of a start: no project was ever opened here, so there is one thing to do, and it is
 *  the screen's act (`first-run/start-screen.tsx`). */
function FirstProject(props: { readonly machine: string | null; readonly open: () => void }) {
  return (
    <StartScreen
      at="project"
      order={3}
      head={{}}
      mark={<Icon name="folder" size={40} />}
      title="Open Your First Project"
      lead={`A folder${props.machine === null ? '' : ` on ${props.machine}`} for your agent to work in. Each project keeps its own chats.`}
      foot={
        <Button look="ink" block hint={keyWords('open-folder')} onClick={props.open}>
          Open Folder…
        </Button>
      }
    />
  )
}

/** The machine's recent projects, each opened with one press, a search over many. */
function Recent(props: { readonly projects: readonly ProjectRow[]; readonly home: string | null }) {
  const { openProject } = useSlots()
  const [query, setQuery] = useState('')
  const now = Date.now()
  const projects: Start[] = matching(props.projects, query).map((project) => ({
    id: project.path,
    label: project.name,
    detail: shortPath(project.path, props.home),
    aside: ago(project.openedAt, now),
    glyph: glyph('folder'),
    run: () => openProject?.(project.path),
  }))
  return (
    <section className="lx-project-chooser-recent" aria-label="Recent projects">
      <h2 className="lx-project-chooser-label">Recent</h2>
      {props.projects.length >= SEARCH_FROM ? (
        <SearchField query={query} set={setQuery} label="Search projects" />
      ) : null}
      {projects.length > 0 ? (
        <StartList label="Open a project" starts={projects} />
      ) : (
        <p className="lx-quiet lx-project-chooser-none">No project matches.</p>
      )}
    </section>
  )
}

/** The recent projects, their places while they are read, or that there are none. */
function Listed(props: {
  readonly waiting: boolean
  readonly projects: readonly ProjectRow[]
  readonly home: string | null
}) {
  const { waiting, projects, home } = props
  if (waiting)
    // The machine's recent projects on their way: their rows' places, never a sentence.
    return (
      <MachineWait>
        <section className="lx-project-chooser-recent" aria-label="Recent projects">
          <h2 className="lx-project-chooser-label">Recent</h2>
          <StartListWaiting count={3} two />
        </section>
      </MachineWait>
    )
  return projects.length > 0 ? (
    <Recent projects={projects} home={home} />
  ) : (
    <p className="lx-quiet lx-project-chooser-none">The projects you open show here.</p>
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
  const open: Start = {
    id: 'open-folder',
    label: 'Open Folder…',
    glyph: glyph('new-folder'),
    chord: keyWords('open-folder'),
    run: () => host.post({ type: 'folder.open' }),
  }
  const away = useComputerAway()
  const recent = openProject !== undefined && props.projects.length > 0
  const reach = props.reach ?? 'ready'
  if (reach === 'none')
    return (
      <div className="lx-project-chooser">
        <Head />
        <NoMachine />
      </div>
    )
  const waiting = reach === 'starting'
  // A computer that cannot answer leads with why, and the one thing to do there: nothing here
  // would open, so nothing is offered above it.
  if (waiting && away)
    return (
      <div className="lx-project-chooser">
        <header className="lx-project-chooser-head">
          <span className="lx-empty-mark" aria-hidden="true" />
        </header>
        <MachineWait>{null}</MachineWait>
      </div>
    )
  if (!waiting && opens && props.projects.length === 0)
    return <FirstProject machine={props.machine ?? null} open={open.run} />
  return (
    <div className="lx-project-chooser" aria-busy={waiting || undefined}>
      <Head machine={props.machine} />
      {opens ? <StartList label="Open a folder" starts={[open]} /> : null}
      <Listed waiting={waiting} projects={recent ? props.projects : []} home={props.home ?? null} />
    </div>
  )
}
