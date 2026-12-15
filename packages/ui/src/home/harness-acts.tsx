/**
 * What a harness's row in the agents panel does besides signing in: Sign Out once it is signed
 * in, Remove where it was added here (from the registry or by its command), in one menu behind the
 * row's quiet "⋯" (a control only for pointing shows when its row is pointed at or focused, and
 * always under a finger). Each is asked first in the ui's one dialog: signing in again takes the
 * browser or a key, and removing takes the install off the machine. None, no menu.
 */
import type { AgentsView, HarnessView } from '@localix-code/contracts'
import { busyWith, installRunning } from '@localix-code/contracts'
import { useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { Menu } from '../controls/menu.tsx'
import type { ListEntry } from '../controls/option-list.tsx'
import { useHost } from '../host.tsx'

/** The two acts the menu may hold, each asked first. */
const ASKS = {
  signout: (name: string) => ({
    tone: 'neutral' as const,
    icon: 'shield' as const,
    title: `Sign out of ${name}?`,
    detail: 'Its chats stay. Signing in again takes its browser page or a key.',
    yes: 'Sign Out',
  }),
  remove: (name: string) => ({
    tone: 'danger' as const,
    icon: 'trash' as const,
    title: `Remove ${name}?`,
    detail: 'Its install leaves this machine. Its chats stay; adding it again brings it back.',
    yes: 'Remove',
  }),
}
type Act = keyof typeof ASKS

export function HarnessActs(props: { readonly harness: HarnessView; readonly agents: AgentsView }) {
  const { harness, agents } = props
  const host = useHost()
  const [asking, setAsking] = useState<Act | null>(null)
  // Its own change holds both; the one install the daemon runs at a time holds Remove too.
  const own = busyWith(agents, harness.id) !== null
  const signed = agents.signedIn[harness.id] === 'authenticated'
  const entries: ListEntry[] = [
    ...(signed ? [{ id: 'signout', label: 'Sign Out…', disabled: own }] : []),
    ...(harness.removable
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
  if (entries.length === 0) return null
  const ask = asking === null ? null : ASKS[asking](harness.name)
  const intents = {
    signout: { type: 'agent.signout', id: harness.id },
    remove: { type: 'agent.remove', id: harness.id },
  } as const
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
            host.post(intents[asking])
            setAsking(null)
          }}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  )
}
