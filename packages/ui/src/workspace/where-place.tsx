/**
 * One computer's page in the sheet of where the person works (`where-sheet.tsx`), one list that
 * scrolls: the computer's projects (`where-projects.tsx`), under a field that finds one where
 * there are many, and Open Folder at the page's foot, where a thumb is. It opens the computer's
 * folders as the next page of the sheet (`where-folder.tsx`, the sheet's stack), Back over it;
 * where the host has no tree of its own (the system's panel on the Mac) it opens the host's. Until
 * the computer answers its places are skeleton rows, or why it will not answer (`MachineWait`).
 */
import { useState } from 'react'

import { Button } from '../controls/button.tsx'
import { useSheetStack } from '../controls/sheet-stack.tsx'
import { SkeletonRows } from '../controls/skeleton.tsx'
import { MachineWait, waitingOf } from '../home/machine-wait.tsx'
import type { MachineEntry } from '../machines/machine-list.ts'
import { useSlots } from '../slots.tsx'
import type { CrumbWork, FolderWay } from './crumbs-props.ts'
import { PlacesFind } from './places-parts.tsx'
import { usePageSnapshot } from './snapshot.ts'
import { WhereFolder } from './where-folder.tsx'
import { WhereProjects } from './where-projects.tsx'

/** Open Folder: the folders' page over this one, or the host's own way; none where neither is. */
function OpenFolder(props: { readonly work: CrumbWork; readonly way: FolderWay | undefined }) {
  const { work, way } = props
  const stack = useSheetStack()
  const run =
    way !== undefined && stack !== null
      ? () => stack.push({ title: 'Open Folder', body: <WhereFolder work={work} way={way} /> })
      : work.openFolder
  if (run === undefined) return null
  return (
    <div className="lx-places-foot">
      <Button block onClick={run}>
        Open Folder
      </Button>
    </div>
  )
}

/** How many projects a list holds before a field that finds one stands over it. */
const FIND_FROM = 8

/** A computer's page; another computer's reads why it has nothing yet from its own connection,
 *  by the one owner of it (`waitingOf`), the computer in use's from the window's. */
export function WherePlace(props: {
  readonly work: CrumbWork
  readonly entry?: MachineEntry | undefined
}) {
  const { work, entry } = props
  const { view } = usePageSnapshot(work.store)
  const self = useSlots().machines?.self ?? 'This device'
  const [query, setQuery] = useState('')
  const waiting =
    entry === undefined
      ? undefined
      : waitingOf({ connection: view.connection, entry, self, now: Date.now() })
  if (view.connection.phase !== 'ready')
    return (
      <div className="lx-where-place" aria-busy="true">
        <MachineWait of={waiting}>
          <div className="lx-places-wait">
            <SkeletonRows count={6} />
          </div>
        </MachineWait>
      </div>
    )
  // The tree starts at the computer's home, as its view says it; else where the host's walk does.
  const home = view.system?.home ?? null
  const way =
    work.folders && home !== null ? { ...work.folders, start: home, note: undefined } : work.folders
  return (
    <div className="lx-where-place">
      <div className="lx-where-scroll">
        {view.projects.length > FIND_FROM ? (
          <PlacesFind label="Find a project" query={query} set={setQuery} />
        ) : null}
        <WhereProjects work={work} projects={view.projects} query={query} />
      </div>
      <OpenFolder work={work} way={way} />
    </div>
  )
}
