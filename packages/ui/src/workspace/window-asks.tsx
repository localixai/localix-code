/**
 * What a desktop's window asks over itself, one at a time as each comes: a terminal asked for on a
 * computer that gives this device no shell (`shell-off.tsx`), a device asking the person for what
 * its grant leaves to them (`home/access-ask.tsx`), and the computer's remote access asked once,
 * its first run (`first-run/remote-step.tsx`, TERM-150), once the start has its agent. The window's foot draws them, which a
 * phone's window has none of.
 */
import type { ViewState } from '@localix-code/contracts'
import { useState } from 'react'

import { goThroughAgain, useAgain } from '../first-run/again.ts'
import { RemoteStep } from '../first-run/remote-step.tsx'
import { usePageFlag } from '../flags.tsx'
import { REMOTE_FLAGS, useRemoteAccess } from '../machines/remote-access.tsx'
import { VoiceDialog, VoiceStep } from '../voice/voice-step.tsx'
import { AccessAsks } from '../home/access-ask.tsx'
import { ShellOffFor } from './shell-off.tsx'

/** All of them once more: what is on already is not asked for. */
function StepsAgain() {
  const access = useRemoteAccess()
  const [remote, setRemote] = useState(access?.account === 'in' && !access.on)
  if (remote) return <RemoteStep again over={() => setRemote(false)} />
  return <VoiceDialog open again close={() => goThroughAgain(false)} />
}

/** The first run's steps over the window, one after the other. */
function FirstSteps() {
  const remote = usePageFlag(REMOTE_FLAGS.step)
  const access = useRemoteAccess()
  const asked = remote.on || access === null || access.on
  const again = useAgain()
  if (again) return <StepsAgain />
  return (
    <>
      <RemoteStep />
      {remote.known && asked ? <VoiceStep /> : null}
    </>
  )
}

export function WindowAsks(props: {
  readonly view: {
    readonly connection: Pick<ViewState['connection'], 'device'>
    readonly devices: ViewState['devices']
    readonly system: ViewState['system']
    /** The computer has its agent, or was not to be asked for one: a first start is over. */
    readonly settled: boolean
  }
  /** Puts the shell's dialog away while a terminal asked for is off; null otherwise. */
  readonly shellOff: (() => void) | null
}) {
  const { view } = props
  return (
    <>
      <ShellOffFor close={props.shellOff} view={view} />
      <AccessAsks devices={view.devices} machine={view.system?.name ?? 'this computer'} />
      {view.settled ? <FirstSteps /> : null}
    </>
  )
}
