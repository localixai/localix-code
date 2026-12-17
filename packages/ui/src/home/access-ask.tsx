/**
 * A device asking this machine's owner for what its grant leaves to them (`DevicesView.asks`,
 * `_ai.localix/access/ask`: a browser of the account asking for a shell), asked in the ui's one
 * dialog over whatever is on the screen, one ask at a time, the next after it is answered. Allow
 * holds for as long as the person chooses beside it: this once (what the dialog opens on, so a
 * habit's Return gives the least), while the asking device stays connected, or for good (localixd
 * keeps it in `access.toml`, so it is not asked again). Deny says no. Escape, the close and a
 * press outside only put the question away
 * (`join-hold.ts`): the ask stays open for its time, its row in the Event Center shows it again,
 * and a dialog closed by habit has refused nothing. So a machine's owner never needs a command
 * to let a device of theirs in: the app on the machine asks them.
 */
import type { AccessAnswer, AccessAskView, DevicesView } from '@localix-code/contracts'
import { useState } from 'react'

import type { Choice } from '../controls/choice-field.tsx'
import { ChoiceField } from '../controls/choice-field.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { useHost } from '../host.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { folderName } from '../lib/paths.ts'
import { putJoinAway, useJoinsAway } from './join-hold.ts'

/** What an ask is for, in the title's words and the detail's, with its mark. */
interface Wants {
  readonly title: string
  readonly said: string
  readonly icon: IconName
}

/** The capabilities a device of the account asks for, as a person reads them (LS-TYPE-3). */
const WANTS: Readonly<Record<string, Wants>> = {
  'terminals.shell': {
    title: 'Open a Terminal',
    said: 'It can then run any command here, as you.',
    icon: 'terminal',
  },
  'sessions.start': { title: 'Start Work Sessions', said: '', icon: 'shield' },
  'files.write': { title: 'Change Files', said: '', icon: 'shield' },
  'git.write': { title: 'Change Git', said: '', icon: 'shield' },
}

const wantsOf = (capability: string): Wants =>
  WANTS[capability] ?? { title: `Use ${capability}`, said: '', icon: 'shield' }

/** For how long a yes holds. */
type Held = Exclude<AccessAnswer, 'deny'>

/** The three yeses, each with what it means for this device on this machine. */
const helds = (device: string, machine: string): readonly Choice<Held>[] => [
  { value: 'once', label: 'Once', said: 'For this one time. The next one asks again.' },
  {
    value: 'connection',
    label: 'For Now',
    said: `Until ${device} disconnects from ${machine}.`,
  },
  {
    value: 'always',
    label: 'Always',
    said: `Kept on ${machine} until you take it back in Settings, under the computer’s devices.`,
  },
]

/** An ask as one question among those put away. */
const keyOf = (ask: AccessAskView): string => `access:${ask.id}`

function AccessAsk(props: {
  readonly ask: AccessAskView
  readonly machine: string
  readonly away: () => void
}) {
  const host = useHost()
  const { ask, machine } = props
  const wants = wantsOf(ask.capability)
  const where = ask.folder ? ` in ${folderName(ask.folder)}` : ''
  const [held, hold] = useState<Held>('once')
  const answer = (said: AccessAnswer) =>
    host.post({ type: 'devices.answer', ask: ask.id, answer: said })
  return (
    <Dialog
      open
      tone="neutral"
      icon={wants.icon}
      title={`Allow ${ask.device} to ${wants.title}?`}
      detail={[
        `${ask.device} asks to ${wants.title.toLowerCase()}${where} on ${machine}.`,
        wants.said,
        'Allow only if you just asked for this on that device.',
      ]
        .filter(Boolean)
        .join(' ')}
      yes="Allow"
      no="Deny"
      body={
        <ChoiceField
          label="For how long"
          choices={helds(ask.device, machine)}
          value={held}
          pick={hold}
        />
      }
      onYes={() => answer(held)}
      onNo={() => answer('deny')}
      onClose={props.away}
    />
  )
}

/** The first ask waiting, over the screen; the next one after it is answered. */
export function AccessAsks(props: { readonly devices: DevicesView; readonly machine: string }) {
  const away = useJoinsAway()
  const ask = props.devices.asks.find((each) => !away.has(keyOf(each)))
  return ask ? (
    <AccessAsk
      key={ask.id}
      ask={ask}
      machine={props.machine}
      away={() => putJoinAway(keyOf(ask))}
    />
  ) : null
}
