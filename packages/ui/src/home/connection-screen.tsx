/**
 * What the chat shows when the daemon is not there to talk to: `missing` (no `localixd` on this
 * machine: the one command that installs it, to copy, and Retry), and `failed` or `stopped` (the
 * daemon's own words and the actions the problem offers; where an install would mend it and the host
 * does none, the same command, which updates it too). A settled problem (localixd is not
 * published for this system yet) is a fact, not a failure: a status with its link to read more
 * and nothing to press, since nothing here would change it. Calm, centred, one primary action.
 * While the host sets the daemon up, its progress instead (`setup-progress.tsx`).
 */
import type { Action, ConnectionView, Intent, Problem, ProblemLink } from '@localix-code/contracts'
import { INSTALL_COMMAND } from '@localix-code/contracts'

import { useDaemonActions } from '../abilities.tsx'
import { useSlots } from '../slots.tsx'
import { ProductPicture } from '../welcome/pictures.tsx'
import { Button, LinkButton } from '../controls/button.tsx'
import { CopyCommand } from '../controls/copy-command.tsx'
import type { ButtonLook } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { SetupProgress, useSetupStep } from './setup-progress.tsx'
import type { IconName } from '../lib/icon-names.ts'

const ACTION_FACES: {
  readonly [A in Action]: {
    readonly label: string
    readonly icon: IconName
    readonly look: ButtonLook
  }
} = {
  install: { label: 'Install', icon: 'insert', look: 'ink' },
  'install-terminal': { label: 'Install from a Terminal', icon: 'terminal', look: 'ink' },
  retry: { label: 'Retry', icon: 'retry', look: 'ink' },
  settings: { label: 'Settings', icon: 'gear', look: 'quiet' },
  logs: { label: 'Show Logs', icon: 'doc', look: 'quiet' },
  'update-extension': { label: 'Check for Extension Updates', icon: 'arrow-up', look: 'quiet' },
  'show-extension': { label: 'Show Extension', icon: 'open', look: 'quiet' },
}

/** What is offered when the host does none of a problem's actions. */
const FALLBACK: readonly Action[] = ['retry', 'settings']

function Actions({
  actions,
  post,
}: {
  readonly actions: readonly Action[]
  readonly post: (intent: Intent) => void
}) {
  // Only what the host does is offered: a host that starts localixd itself offers none. When it
  // does none of the problem's own actions, its way on is to try again or change the connection.
  const done = useDaemonActions()
  const own = actions.filter((action) => done.includes(action))
  const offered = own.length > 0 ? own : FALLBACK.filter((action) => done.includes(action))
  if (offered.length === 0) return null
  // The first ink action leads; the others stay quiet beside it.
  let led = false
  return (
    <div className="lx-connection-actions">
      {offered.map((action) => {
        const face = ACTION_FACES[action]
        const look = face.look === 'ink' && led ? 'quiet' : face.look
        if (face.look === 'ink') led = true
        return (
          <Button
            key={action}
            look={look}
            icon={face.icon}
            onClick={() => post({ type: 'daemon', action })}
          >
            {face.label}
          </Button>
        )
      })}
    </div>
  )
}

/** A problem's page to read, drawn as a quiet button that opens it in the browser. */
function ReadMore({ link }: { readonly link: ProblemLink }) {
  return (
    <div className="lx-connection-actions">
      <LinkButton href={link.url} icon="open">
        {link.label}
      </LinkButton>
    </div>
  )
}

/** The command that installs localixd, and updates it: for one that is not there, or one an install
 *  would mend where the host does none itself. */
function ByHand(props: {
  readonly missing: boolean
  readonly problem: Problem
  readonly post: (intent: Intent) => void
}) {
  const done = useDaemonActions()
  const mends = props.problem.actions.includes('install') && !done.includes('install')
  if (!props.missing && !mends) return null
  return (
    <CopyCommand
      command={INSTALL_COMMAND}
      copy={(text) => props.post({ type: 'copy', text })}
      className="lx-connection-command"
    />
  )
}

const MISSING: Problem = {
  title: 'Set Up Localix Code on This Computer',
  detail:
    'Localix Code runs your agents through a small program on this computer. Install it in a terminal, then try again.',
  actions: ['retry'],
}

export function ConnectionScreen({
  connection,
  post,
}: {
  readonly connection: ConnectionView
  readonly post: (intent: Intent) => void
}) {
  const step = useSetupStep()
  const { here } = useSlots()
  if (step !== null) return <SetupProgress step={step} />
  const missing = connection.phase === 'missing'
  const problem = connection.problem ?? MISSING
  const settled = problem.settled === true
  const actions = problem.actions.length > 0 || settled ? problem.actions : (['retry'] as const)
  const mark: IconName = settled ? 'info' : missing ? 'terminal' : 'warn'
  // A first run (localixd not there yet) opens with the product's own picture, as the welcome
  // and every product's first screen do; a problem later keeps its quiet mark.
  const first = missing && !settled
  return (
    <section
      className="lx-connection"
      aria-labelledby="lx-connection-title"
      role={settled ? 'status' : 'alert'}
    >
      {first && here !== undefined ? (
        <ProductPicture product={here} size="hero" live />
      ) : (
        <Icon name={mark} size={20} className="lx-connection-mark" />
      )}
      <h1 id="lx-connection-title" className="lx-connection-title">
        {problem.title}
      </h1>
      <p className="lx-connection-detail">{problem.detail}</p>
      {settled ? null : <ByHand missing={missing} problem={problem} post={post} />}
      {actions.length > 0 ? <Actions actions={actions} post={post} /> : null}
      {problem.link ? <ReadMore link={problem.link} /> : null}
    </section>
  )
}
