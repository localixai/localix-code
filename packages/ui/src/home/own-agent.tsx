/**
 * Adding an agent the ACP registry does not list: its name and the command that starts it speaking
 * ACP on stdio, such as `llx acp`. The command is read as a shell splits it, nothing of a shell run
 * (`commandWords`); the daemon writes the agent into its `harnesses.toml`. Return in either field
 * adds it; what keeps it from being added is said under the fields, in place of the hint
 * (`checkOwnAgent`). The fields empty once the daemon lists the agent.
 */
import type { AgentsView, HarnessId, HarnessView } from '@localix-code/contracts'
import { busyWith, installRunning } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useEffect, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { useHost } from '../host.tsx'
import { useCoarse } from '../lib/screen.ts'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { checkOwnAgent } from './own-agent-check.ts'

const HINT = 'Any agent that speaks ACP on stdio, by the command that starts it.'

export function OwnAgent({
  agents,
  harnesses,
}: {
  readonly agents: AgentsView
  readonly harnesses: readonly HarnessView[]
}) {
  const host = useHost()
  // Under a finger each field has its name over it and the act stands under both, full width.
  const finger = useCoarse()
  const [name, setName] = useState('')
  const [line, setLine] = useState('')
  const [sent, setSent] = useState<HarnessId | null>(null)
  useEffect(() => {
    if (sent !== null && harnesses.some((harness) => harness.id === sent)) {
      setName('')
      setLine('')
      setSent(null)
    }
  }, [harnesses, sent])
  const { intent, why } = checkOwnAgent(name, line, harnesses, installRunning(agents) !== null)
  const adding = sent !== null && busyWith(agents, sent) === 'add'
  const add = () => {
    if (!intent) return
    setSent(intent.id)
    host.post(intent)
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    event.preventDefault()
    add()
  }
  return (
    <div className="lx-agents-own">
      <div className="lx-agents-own-fields">
        <label className="lx-agents-own-name">
          <span className="lx-agents-own-label">Name</span>
          <input
            className="lx-input"
            type="text"
            value={name}
            placeholder={finger ? 'My agent' : 'Name'}
            aria-label="The agent's name"
            spellCheck={false}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={onKey}
          />
        </label>
        <label className="lx-agents-own-command">
          <span className="lx-agents-own-label">Command</span>
          <input
            className="lx-input"
            type="text"
            value={line}
            placeholder={finger ? 'llx acp' : 'Command, such as llx acp'}
            aria-label="The command that starts the agent"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(event) => setLine(event.target.value)}
            onKeyDown={onKey}
          />
        </label>
        <Button
          aria-label="Add this agent"
          {...(finger ? { block: true, look: 'ink' } : {})}
          disabled={intent === null}
          onClick={add}
        >
          {finger ? 'Add Agent' : 'Add'}
        </Button>
      </div>
      {adding ? (
        <ShimmerText className="lx-agents-said">Adding…</ShimmerText>
      ) : (
        <span className={why ? 'lx-agents-failed' : 'lx-agents-said'}>{why ?? HINT}</span>
      )}
    </div>
  )
}
