/**
 * The middle of a window with no project open (TERM-124): the choice of a project, over the whole
 * width. It reads the machine's recent projects, its home folder and its name from the page's
 * state, as the chat's own screen would, and how the window stands with its machine: none in use
 * where the host lists machines and this window is on none of them, else as the connection is.
 * A computer whose engine is being set up says so first (`first-run/engine-step.tsx`), and one with no
 * agent yet is asked for one (`first-run/agent-step.tsx`).
 */
import type { Phase, ViewState } from '@localix-code/contracts'

import { useAgentStep } from '../first-run/agent-step.tsx'
import { useEngineStep } from '../first-run/engine-step.tsx'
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

/** How the window stands with its machine for a project: the rows wait while an answer is on its way
 *  (its agents, its projects not listed yet), never "none yet". */
function reachOf(view: ViewState, now: Reach, waits: boolean): Reach {
  if (now !== 'ready') return now
  const listing = view.projects.length === 0 && listsYet(view)
  return waits || listing ? 'starting' : 'ready'
}

export function ProjectChoice({ store }: { readonly store: PageStore }) {
  const { view } = usePageSnapshot(store)
  const { machines: slot, noDaemon } = useSlots()
  // The agent first, then the project it works in: one line to a chat that answers.
  const agent = useAgentStep(view)
  const engine = useEngineStep(view.connection.phase, agent.at !== 'wait')
  if (noDaemon !== undefined) return <div className="lx-project-choice">{noDaemon}</div>
  const first = engine ?? (agent.at === 'step' ? agent.step : null)
  if (first !== null) return <div className="lx-project-choice">{first}</div>
  const entry = slot?.list.find((each) => each.id === slot.current)
  const now: Reach =
    slot !== undefined && entry === undefined ? 'none' : REACH[view.connection.phase]
  return (
    <div className="lx-project-choice">
      <NoFolder
        projects={view.projects}
        reach={reachOf(view, now, agent.at === 'wait')}
        home={view.system?.home ?? null}
        machine={view.system?.name ?? entry?.name ?? null}
      />
    </div>
  )
}
