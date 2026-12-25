/**
 * What goes on beside the chat, one line in the composer's top: the session's subagents and the
 * commands it keeps running. Folded it speaks of one, the one that wants the person first (a
 * question, then work under way, then what is done), and says how many there are; unfolded, all of
 * them, the subagents then the commands. It lists the subagents since the person's last message
 * (`agent-tree.ts`) and any command that still runs, with the turn idle too: that is what
 * background means.
 */
import type { BackgroundWork, Item, SessionView, SubagentView } from '@localix-code/contracts'
import { useMemo, useState } from 'react'

import { Icon } from '../icons/icon.tsx'
import { headOf, listedSubagents } from '../lib/agent-tree.ts'
import { BACKGROUND, PHASES, subagentName } from '../lib/subagents.ts'
import { PhaseMark } from '../session/subagents/subagent-card.tsx'
import { useSubagentItems, useSubagents } from '../session/subagents/subagents-context.tsx'
import { AgentRows, Doing } from './agent-rows.tsx'
import { commandName, CommandRows, commandsOf, lastSaid } from './command-rows.tsx'
import { Strip } from './strip.tsx'

const counted = (count: number, one: string): string =>
  `${String(count)} ${count === 1 ? one : `${one}s`}`

/** The line's words for a subagent, or for a command where that is what still runs. */
function headline(
  agent: SubagentView | null,
  command: BackgroundWork | undefined,
  items: readonly Item[],
) {
  if (agent !== null && (PHASES[agent.phase].live || command === undefined))
    return {
      mark: <PhaseMark subagent={agent} />,
      words: (
        <>
          <span className="lx-strip-name">{subagentName(agent)}</span>
          <span className="lx-strip-doing">
            <Doing subagent={agent} />
          </span>
        </>
      ),
    }
  if (command === undefined) return null
  const name = commandName(command, items)
  return {
    mark: <Icon name={BACKGROUND[command.kind].icon} />,
    words: (
      <>
        <span className={name.code ? 'lx-strip-name lx-strip-mono' : 'lx-strip-name'}>
          {name.words}
        </span>
        <span className="lx-strip-doing lx-strip-mono">{lastSaid(command)}</span>
      </>
    ),
  }
}

export function WorkStrip({ session }: { readonly session: SessionView }) {
  const subagents = useSubagents()
  const items = useSubagentItems()
  const [open, setOpen] = useState(false)
  const agents = useMemo(() => listedSubagents(subagents.all, items), [subagents.all, items])
  const commands = commandsOf(session)
  const head = headline(headOf(agents), commands[0], session.items)
  if (head === null) return null
  const count = agents.length + commands.length
  const words = [
    agents.length > 0 ? counted(agents.length, 'subagent') : '',
    commands.length > 0 ? counted(commands.length, 'command') : '',
  ].filter(Boolean)
  return (
    <Strip
      label={`At work: ${words.join(', ')}`}
      mark={head.mark}
      summary={head.words}
      meta={count > 1 ? <span className="lx-strip-count">{count}</span> : null}
      open={open}
      setOpen={setOpen}
    >
      <AgentRows listed={agents} fold={() => setOpen(false)} />
      <CommandRows work={commands} items={session.items} />
    </Strip>
  )
}
