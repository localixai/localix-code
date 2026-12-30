/**
 * The desktop's first run of remote access (TERM-150): once the window has its computer (signed
 * in, its engine set up and answering), one step, drawn as the product's stories are (the ui's one
 * dialog with the app's picture in motion): what remote access is for in one sentence, Turn On
 * first and Not Now beside it. Turned on, it shows the address a phone opens and its QR code, and
 * Done. Answered either way, a page flag keeps it from asking again on every client of the
 * computer. It reads the one model of remote access (`machines/remote-access.tsx`), so it is only
 * where the window can turn it on; the workspace's foot draws it, which only a desktop's window
 * has (the editor's panel turns it on from Settings, as the design has it).
 */
import { useState } from 'react'

import { Dialog } from '../controls/dialog.tsx'
import { usePageFlag } from '../flags.tsx'
import { AddressCode } from '../machines/address-code.tsx'
import { REMOTE_FLAGS, REMOTE_WORDS, useRemoteAccess } from '../machines/remote-access.tsx'
import { ProductPicture } from '../welcome/pictures.tsx'

/** Where the step stands in this window: asking, showing the address once turned on, or put by. */
type Stage = 'ask' | 'on' | 'done'

/** `again`: it was answered before, and is asked once more; `over` is called once it is put by. */
export function RemoteStep(props: { readonly again?: boolean; readonly over?: () => void }) {
  const remote = useRemoteAccess()
  const asked = usePageFlag(REMOTE_FLAGS.step)
  const [stage, setStage] = useState<Stage>('ask')
  const isDue = props.again === true || (asked.known && !asked.on)
  const asks = remote?.account === 'in' && !remote.on && isDue
  const done = () => {
    setStage('done')
    props.over?.()
  }
  if (stage === 'on')
    return (
      <Dialog
        open
        tone="neutral"
        icon="phone"
        title="Remote Access Is On"
        detail={
          remote?.address
            ? 'Open the address on your phone, or point its camera at the code, and sign in with this account.'
            : 'Sign in with this account on your phone to reach this computer.'
        }
        yes="Done"
        solo
        {...(remote?.address ? { body: <AddressCode address={remote.address} /> } : {})}
        onYes={done}
        onClose={done}
      />
    )
  if (stage !== 'ask' || !asks || remote === null) return null
  const answer = (on: boolean) => {
    if (on) remote.set(true)
    asked.set(true)
    if (on) setStage('on')
    else done()
  }
  return (
    <Dialog
      open
      tone="neutral"
      icon="globe"
      title={REMOTE_WORDS.name}
      detail={REMOTE_WORDS.what}
      yes={REMOTE_WORDS.turnOn}
      no="Not Now"
      picture={<ProductPicture product="mobile" size="hero" live />}
      onYes={() => answer(true)}
      onNo={() => answer(false)}
      onClose={() => answer(false)}
    />
  )
}
