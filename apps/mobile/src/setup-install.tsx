/**
 * The first server's setup as a step of the first screen: the picture at work, what is being put
 * in place (a small Ubuntu inside the app, with Node.js, localixd and the agents), the install's
 * one line with its bar (every step a tap away), and where it stopped with why and Retry. The
 * chat opens once the server runs with all it was given (`ready`); Skip for now opens it sooner,
 * the install going on behind it and shown in the chat's corner until it ends. The app may go to
 * the background meanwhile, and opened again it comes back to this step.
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
        <ProductPicture product="mobile" size="hero" live />
        <h1 className="phone-title setup-title">Installing Ubuntu</h1>
        <p className="phone-lead">
          Your agents run in a small Ubuntu inside this app, with Node.js and localixd. Nothing
          changes on the rest of the phone, and it needs no root.
        </p>
        <p className="phone-hint m-0 text-center">
          A few minutes. It goes on if you leave the app.
        </p>
      </div>
      <div className="setup-actions">
        {server.job === null ? null : (
          <InstallSteps job={server.job} failed={failed} shown="sheet" />
        )}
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
        <button type="button" className="setup-other" onClick={() => ready(server)}>
          Skip for now
        </button>
      </div>
    </>
  )
}
