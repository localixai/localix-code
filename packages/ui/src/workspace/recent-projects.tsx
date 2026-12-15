/**
 * The machine's recent projects in the side of a window with no project open (a browser, which
 * cannot know the computer's home): localixd's list for every client, pinned first, then the last
 * opened first (`_ai.localix/projects/list`), each opened with one press. Drawn as the side's
 * chats are, a quiet heading over plain rows; nothing while the machine lists none.
 */
import { Icon } from '../icons/icon.tsx'
import { dirname, folderName } from '../lib/paths.ts'
import type { PageStore } from '../page/store.ts'
import { usePageSnapshot } from './snapshot.ts'

export function RecentProjects(props: {
  readonly store: PageStore
  readonly open: (path: string) => void
}) {
  const { projects } = usePageSnapshot(props.store).view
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
