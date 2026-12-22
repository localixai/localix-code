/**
 * What a harness's row in the agents panel does besides signing in, in one menu behind the row's
 * quiet "⋯" (a control only for pointing shows when its row is pointed at or focused, and always
 * under a finger): once it is signed in, Sign Out and Switch Account, where this device may sign
 * agents in; Remove where it was added here (from the registry or by its command) and this device
 * manages the machine. Nothing the machine would refuse is offered; none, no menu. Each is asked
 * first in the ui's one dialog: signing in again takes the browser or a key, and removing takes
 * the install off the machine. Switch Account signs out and starts the sign-in again by the
 * agent's one way (the core begins it on the sign-out's answer), or, with several, asks the row
 * to open their list once the agent is signed out (`chooseWay`).
 */
import type { AgentsView, HarnessView } from '@localix-code/contracts'
import { busyWith, installRunning } from '@localix-code/contracts'
import { useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { Menu } from '../controls/menu.tsx'
import type { ListEntry } from '../controls/option-list.tsx'
import { useHost } from '../host.tsx'
import { waysOf } from './agent-sign-in.tsx'

/** What this device may do to agents on the machine, by its grant's decisions. */
export interface AgentRights {
  /** Sign agents in and out (`agents.login`). */
  readonly login: boolean
  /** Add and remove agents (`daemon.update`). */
  readonly manage: boolean
  /** Add one by its command: a program for the machine to run (`mcp.local` too). */
  readonly command: boolean
}

/** The rights a grant's denied decisions leave. */
export const rightsOf = (denied: readonly string[]): AgentRights => ({
  login: !denied.includes('agents.login'),
  manage: !denied.includes('daemon.update'),
  command: !denied.includes('daemon.update') && !denied.includes('mcp.local'),
})

/** The acts the menu may hold, each asked first. */
const ASKS = {
  signout: (name: string) => ({
    tone: 'neutral' as const,
    icon: 'shield' as const,
    title: `Sign out of ${name}?`,
    detail: 'Its chats stay. Signing in again takes its browser page or a key.',
    yes: 'Sign Out',
  }),
  switch: (name: string) => ({
    tone: 'neutral' as const,
    icon: 'shield' as const,
    title: `Switch ${name}’s account?`,
    detail: 'This signs this agent out and opens its sign-in again. Its chats stay.',
    yes: 'Switch Account',
  }),
  remove: (name: string) => ({
    tone: 'danger' as const,
    icon: 'trash' as const,
    title: `Remove ${name}?`,
    detail: 'Its install leaves this computer. Its chats stay; adding it again brings it back.',
    yes: 'Remove',
  }),
}
type Act = keyof typeof ASKS

interface Props {
  readonly harness: HarnessView
  readonly agents: AgentsView
  readonly may: AgentRights
  /** Opens the agent's ways once it is signed out: a switch of account with several. */
  readonly chooseWay: () => void
}

function entriesOf({ harness, agents, may }: Props, ways: number): ListEntry[] {
  // Its own change holds every act; the one install the daemon runs at a time holds Remove too.
  const own = busyWith(agents, harness.id) !== null
  const signed = may.login && agents.signedIn[harness.id] === 'authenticated'
  return [
    ...(signed ? [{ id: 'signout', label: 'Sign Out…', disabled: own }] : []),
    ...(signed && ways > 0 ? [{ id: 'switch', label: 'Switch Account…', disabled: own }] : []),
    ...(may.manage && harness.removable
      ? [
          {
            id: 'remove',
            label: 'Remove…',
            danger: true,
            disabled: own || installRunning(agents) !== null,
            divided: signed,
          },
        ]
      : []),
  ]
}

export function HarnessActs(props: Props) {
  const { harness } = props
  const host = useHost()
  const ways = waysOf(harness)
  const [asking, setAsking] = useState<Act | null>(null)
  const entries = entriesOf(props, ways.length)
  if (entries.length === 0) return null
  const ask = asking === null ? null : ASKS[asking](harness.name)
  const run: Record<Act, () => void> = {
    signout: () => host.post({ type: 'agent.signout', id: harness.id }),
    remove: () => host.post({ type: 'agent.remove', id: harness.id }),
    switch: () => {
      const [only] = ways
      if (ways.length === 1 && only !== undefined)
        return host.post({ type: 'agent.switch', id: harness.id, method: only.id })
      host.post({ type: 'agent.signout', id: harness.id })
      props.chooseWay()
    },
  }
  return (
    <>
      <Menu
        className="lx-agents-menu"
        label={`${harness.name} actions`}
        entries={entries}
        align="end"
        pick={(entry) => setAsking(entry.id as Act)}
        trigger={(trigger) => (
          <IconButton {...trigger} icon="dots" label={`${harness.name} actions`} size="sm" />
        )}
      />
      {ask === null || asking === null ? null : (
        <Dialog
          open
          {...ask}
          onYes={() => {
            run[asking]()
            setAsking(null)
          }}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  )
}
