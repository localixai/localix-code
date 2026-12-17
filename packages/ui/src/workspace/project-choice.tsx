/**
 * The middle of a window with no project open (TERM-124): the choice of a project, over the whole
 * width. It reads the machine's recent projects, its home folder and its name from the page's
 * state, as the chat's own screen would, and how the window stands with its machine: none in use
 * where the host lists machines and this window is on none of them, else as the connection is.
 */
import type { Phase } from '@localix-code/contracts'

import type { Reach } from '../home/no-folder.tsx'
import { NoFolder } from '../home/no-folder.tsx'
import type { PageStore } from '../page/store.ts'
import { useSlots } from '../slots.tsx'
import { listsYet } from './recent-projects.tsx'
import { usePageSnapshot } from './snapshot.ts'

/** How each phase of the connection stands for opening a project. */
const REACH: { readonly [P in Phase]: Reach } = {
  starting: 'starting',
  ready: 'ready',
  missing: 'none',
  failed: 'none',
  stopped: 'none',
}

export function ProjectChoice({ store }: { readonly store: PageStore }) {
  const { view } = usePageSnapshot(store)
  const { machines: slot, noDaemon } = useSlots()
  if (noDaemon !== undefined) return <div className="lx-project-choice">{noDaemon}</div>
  const entry = slot?.list.find((each) => each.id === slot.current)
  const now: Reach =
    slot !== undefined && entry === undefined ? 'none' : REACH[view.connection.phase]
  // Answered, its projects not listed yet: the chooser's rows still wait, never "none yet".
  const reach: Reach =
    now === 'ready' && view.projects.length === 0 && listsYet(view) ? 'starting' : now
  return (
    <div className="lx-project-choice">
      <NoFolder
        projects={view.projects}
        reach={reach}
        home={view.system?.home ?? null}
        machine={view.system?.name ?? entry?.name ?? null}
      />
    </div>
  )
}
