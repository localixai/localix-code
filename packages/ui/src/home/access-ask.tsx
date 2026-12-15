/**
 * A device asking this machine's owner for what its grant leaves to them (`DevicesView.asks`,
 * `_ai.localix/access/ask`: a browser of the account asking for a shell), asked in the ui's one
 * dialog over whatever is on the screen, one ask at a time, the next after it is answered. Allow
 * lets the device do it for good (localixd keeps it in `access.toml`, so it is not asked again);
 * Deny, or closing the dialog, says no. So a machine's owner never needs a command to let a
 * device of theirs in: the app on the machine asks them.
 */
import type { AccessAskView, DevicesView } from '@localix-code/contracts'

import { Dialog } from '../controls/dialog.tsx'
import { useHost } from '../host.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { folderName } from '../lib/paths.ts'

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

function AccessAsk(props: { readonly ask: AccessAskView; readonly machine: string }) {
  const host = useHost()
  const { ask, machine } = props
  const wants = wantsOf(ask.capability)
  const where = ask.folder ? ` in ${folderName(ask.folder)}` : ''
  const answer = (allow: boolean) => host.post({ type: 'devices.answer', ask: ask.id, allow })
  return (
    <Dialog
      open
      tone="neutral"
      icon={wants.icon}
      title={`Allow ${ask.device} to ${wants.title}?`}
      detail={[
        `${ask.device} asks to ${wants.title.toLowerCase()}${where} on ${machine}.`,
        wants.said,
        'Allow it only for your own device; you won’t be asked again.',
      ]
        .filter(Boolean)
        .join(' ')}
      yes="Allow"
      no="Deny"
      onYes={() => answer(true)}
      onClose={() => answer(false)}
    />
  )
}

/** The first ask waiting, over the screen; the next one after it is answered. */
export function AccessAsks(props: { readonly devices: DevicesView; readonly machine: string }) {
  const ask = props.devices.asks[0]
  return ask ? <AccessAsk key={ask.id} ask={ask} machine={props.machine} /> : null
}
