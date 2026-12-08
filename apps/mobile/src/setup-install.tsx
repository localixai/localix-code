/**
 * The first server's setup as a step of the first screen, so the person sees it through before
 * the chat: the picture at work, what is being put in place, the install's one line with its bar
 * (every step a tap away), and where it stopped with why and Retry. The chat opens only once the
 * server runs with all it was given (`ready`); the app may go to the background meanwhile, and
 * opened again it comes back to this step.
 */
import { useEffect, useSyncExternalStore } from 'react'

import type { Local } from './local.ts'
import { InstallSteps } from './local-steps.tsx'
import type { LocalServer } from './local-wire.ts'
import { ProductPicture } from '@localix-code/ui'

export function InstallStep(props: {
  readonly local: Local
  readonly id: string
  readonly ready: (server: LocalServer) => void
}) {
  const { local, id, ready } = props
  const { servers } = useSyncExternalStore(local.subscribe, local.snapshot)
  const server = servers.find((each) => each.id === id) ?? null
  const done = server !== null && server.installed && server.phase === 'running'
  useEffect(() => {
    if (done) ready(server)
  }, [done, server, ready])
  if (server === null) return null
  const failed = server.phase === 'failed'
  return (
    <>
      <div className="setup-top">
        <ProductPicture product="mobile" live className="setup-hero" />
        <h1 className="phone-title setup-title">Setting up</h1>
        <p className="phone-lead">
          Ubuntu, Node.js, localixd and your agents, inside this app. A few minutes; you can leave
          the app meanwhile.
        </p>
      </div>
      <div className="setup-actions">
        {server.job === null ? null : <InstallSteps job={server.job} failed={failed} />}
        {failed ? (
          <>
            <p className="phone-problem" role="alert">
              {server.why ?? 'The setup stopped.'}
            </p>
            <button
              type="button"
              className="phone-primary"
              onClick={() => void local.start(id).catch(() => undefined)}
            >
              Retry
            </button>
          </>
        ) : null}
      </div>
    </>
  )
}
