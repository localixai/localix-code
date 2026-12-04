/**
 * A new chat in a window with no folder: a session runs in a folder (its agent works there), so
 * there is no model to offer and nothing a first prompt could start. The new chat says so and
 * opens a folder from its button, where the host opens folders; once one is open, the usual new chat comes back by itself.
 */
import { useCan } from '../abilities.tsx'
import { useHost } from '../host.tsx'

export function NoFolder() {
  const host = useHost()
  const opens = useCan('folder.open')
  return (
    <div className="lx-no-folder">
      <p className="lx-no-agent-head">Open a folder to start a chat</p>
      <p className="lx-quiet">The agent works inside the folder you open.</p>
      {opens ? (
        <button
          type="button"
          className="lx-button lx-button-ink"
          onClick={() => host.post({ type: 'folder.open' })}
        >
          Open Folder…
        </button>
      ) : null}
    </div>
  )
}
