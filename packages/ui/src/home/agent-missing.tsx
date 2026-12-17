/**
 * An agent whose own program is not on the computer, one block for the agents panel and the model
 * picker (TERM-150): what is true ("Codex is not installed on Studio.", or, where what is missing
 * is a program it needs and not the agent itself, "Codex needs node, which is not installed on
 * Studio.", in the daemon's words), the line that installs it where the daemon has one (for the
 * person to copy; nothing here makes one up), How to Install that program from the address the
 * daemon gives (`url`), hidden only where it gives none, and Check Again, which has the computer look for its
 * agents anew (`agents.refresh`: commands on its search path, their versions). The computer is
 * named as the window names it: the host's list's current entry, else as it names itself.
 */
import type { HarnessView } from '@localix-code/contracts'

import { useAgents } from '../agents-context.tsx'
import { Button, LinkButton } from '../controls/button.tsx'
import { CopyCommand } from '../controls/copy-command.tsx'
import { useHost } from '../host.tsx'
import { useSlots } from '../slots.tsx'

/** What the window calls the computer it is on; "this computer" where nothing names it. */
function useComputerName(): string {
  const machines = useSlots().machines
  const { computer } = useAgents()
  const entry = machines?.list.find((each) => each.id === machines.current)
  return entry?.name ?? computer ?? 'this computer'
}

/** The program the daemon says the agent needs, by its name, where it is not the agent's own
 *  (an npm build's `node`); null where it is the agent itself, or none is named. */
function neededOf(harness: Pick<HarnessView, 'id' | 'name' | 'command'>): string | null {
  const program = harness.command
    ?.split(/[\\/]/)
    .at(-1)
    ?.replace(/\.(cmd|exe)$/i, '')
  if (!program) return null
  const own = `${harness.id} ${harness.name}`.toLowerCase()
  return own.includes(program.toLowerCase()) ? null : program
}

export function AgentMissing({ harness }: { readonly harness: HarnessView }) {
  const host = useHost()
  const computer = useComputerName()
  const needed = neededOf(harness)
  const said =
    needed === null
      ? `${harness.name} is not installed on ${computer}.`
      : `${harness.name} needs ${needed}, which is not installed on ${computer}.`
  return (
    <div className="lx-agents-ask">
      <p className="lx-agents-ask-say">{said}</p>
      {harness.install ? (
        <CopyCommand command={harness.install} label="Copy the install line" />
      ) : null}
      <div className="lx-agents-ask-actions">
        {harness.url ? (
          <LinkButton href={harness.url}>{`How to Install ${needed ?? harness.name}`}</LinkButton>
        ) : null}
        {/* The block's one primary, last, as a sign-in's Done: once the program is in, this is
            what the person does here. */}
        <Button look="ink" onClick={() => host.post({ type: 'agents.refresh' })}>
          Check Again
        </Button>
      </div>
    </div>
  )
}
