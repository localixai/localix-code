/**
 * The machine's recent projects in the side of a window with no project open (a browser, which
 * cannot know the computer's home): localixd's list for every client, pinned first, then the last
 * opened first (`_ai.localix/projects/list`), each opened with one press. Drawn as the side's
 * chats are, a quiet heading over plain rows; their places as skeletons while the machine is
 * still read, nothing once it lists none.
 */
import type { ViewState } from '@localix-code/contracts'

import { SkeletonRows } from '../controls/skeleton.tsx'
import { Icon } from '../icons/icon.tsx'
import { dirname, folderName } from '../lib/paths.ts'
import type { PageStore } from '../page/store.ts'
import { usePageSelector } from './snapshot.ts'
import { MachineWait } from '../home/machine-wait.tsx'

/** Whether the machine's lists are still on their way: it has not answered, or its chats are
 *  being listed, and the projects come with them. */
export const listsYet = (view: Pick<ViewState, 'connection' | 'listing'>): boolean =>
  view.connection.phase === 'starting' || view.listing === 'loading'

export function RecentProjects(props: {
  readonly store: PageStore
  readonly open: (path: string) => void
}) {
  const { projects, connection, listing } = usePageSelector(props.store, (snap) => ({
    projects: snap.view.projects,
    connection: snap.view.connection,
    listing: snap.view.listing,
  }))
  // Still being read with the chats: the group's rows wait at their places, as the chats' do.
  if (projects.length === 0 && listsYet({ connection, listing }))
    return (
      // The chats under it say why the computer has nothing yet: this group says it once with them.
      <MachineWait say="nothing">
        <div className="lx-session-group" aria-busy="true">
          <h2 className="lx-group-label">Recent Projects</h2>
          <SkeletonRows count={3} lines={2} />
        </div>
      </MachineWait>
    )
  if (projects.length === 0) return null
  return (
    <div className="lx-session-group">
      <h2 className="lx-group-label">Recent Projects</h2>
      <ul className="lx-session-rows" aria-label="Recent Projects">
        {projects.map((project) => (
          <li key={project.path} className="lx-session-row">
            <button
              type="button"
              className="lx-session-button"
              title={project.path}
              onClick={() => props.open(project.path)}
            >
              <span className="lx-row-lead">
                <Icon name="folder" size={16} />
              </span>
              <span className="lx-row-body">
                <span className="lx-row-main">
                  <span className="lx-row-title">{project.name}</span>
                </span>
                <span className="lx-row-meta">
                  <span className="lx-row-folder">
                    {folderName(dirname(project.path) || project.path)}
                  </span>
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
