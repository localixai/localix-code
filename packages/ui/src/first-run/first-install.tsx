/**
 * The first server's setup as the first screen's last step, as a flow the person watches
 * (`StepFlow`, TERM-123): the phone's own install plan step by step (a small Ubuntu inside the
 * app, its tools, Node.js, localixd, its settings, each agent, their check, the start), each with
 * its share and what it does now (`installSteps`), and where it stopped with why and Retry. It ends
 * on the seal, what the server holds, and Open Chat, which opens the chat by itself when its ring
 * runs out; Skip for Now opens it sooner, the install going on behind it. The app may go to the
 * background meanwhile, and opened again it comes back to this step.
 */
import type { PhoneServer, PhoneServers } from '@localix-code/contracts'
import { useEffect, useSyncExternalStore } from 'react'

import { Button } from '../controls/button.tsx'
import { StepFlow } from '../controls/step-flow.tsx'
import { installSteps } from '../servers/install-steps.ts'

/** What the ready server holds, in one line. */
function holds(server: PhoneServer): string {
  const { ubuntu, localixd } = server.versions
  const agents = server.agents.length
  return [
    ubuntu === null ? null : `Ubuntu ${ubuntu}`,
    localixd === null ? null : `localixd ${localixd}`,
    agents === 0 ? null : `${String(agents)} ${agents === 1 ? 'agent' : 'agents'}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function FirstInstall(props: {
  readonly servers: PhoneServers
  readonly id: string
  /** Opens the chat on the server: once it runs, or sooner when the person skips. */
  readonly ready: (id: string) => void
}) {
  const { servers, id, ready } = props
  const { servers: all } = useSyncExternalStore(servers.subscribe, servers.snapshot)
  const server = all.find((each) => each.id === id) ?? null
  const finished = server !== null && server.installed && server.phase === 'running'
  const job = server?.job ?? null
  // A server ready with no steps to show (set up before this screen came) opens the chat at once.
  useEffect(() => {
    if (finished && job === null) ready(id)
  }, [finished, job, id, ready])
  if (server === null) return null
  const failed = server.phase === 'failed'
  const steps =
    job === null
      ? []
      : installSteps(job, {
          finished,
          stopped: failed ? (server.why ?? 'The setup stopped.') : null,
        })
  return (
    <div className="lx-first-flow">
      <StepFlow
        title="Installing Ubuntu"
        glyph="phone"
        said={{
          waiting: 'Getting it ready',
          running: 'A small Ubuntu inside this app, for your agents',
          done: 'Your agents can work on this phone',
          stopped: 'The setup stopped',
        }}
        steps={steps}
        {...(failed
          ? {
              acts: (
                <>
                  <Button onClick={() => ready(id)}>Skip for Now</Button>
                  <Button look="ink" onClick={() => void servers.start(id).catch(() => undefined)}>
                    Retry
                  </Button>
                </>
              ),
            }
          : {})}
        leave={{ words: 'Skip for Now', press: () => ready(id) }}
        end={{
          title: `${server.name} is ready`,
          said: holds(server),
          go: 'Open Chat',
          seconds: 5,
          press: () => ready(id),
        }}
      />
      <p className="lx-first-hint">
        Nothing changes on the rest of the phone, and it needs no root. It goes on if you leave the
        app.
      </p>
    </div>
  )
}
