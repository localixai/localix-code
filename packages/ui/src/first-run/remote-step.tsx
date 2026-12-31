/**
 * Remote access as one of the first steps (TERM-150): what it is for in one sentence and the one button that turns it on; once it
 * is, the address a phone opens and its code. It reads the one model of remote access (`machines/remote-access.tsx`), so it is
 * only where the window can turn it on. Going past it is an answer too.
 */
import { Button } from '../controls/button.tsx'
import { AddressCode } from '../machines/address-code.tsx'
import type { RemoteAccess } from '../machines/remote-access.tsx'
import { REMOTE_WORDS } from '../machines/remote-access.tsx'
import { ProductPicture } from '../welcome/pictures.tsx'
import { StepWords } from '../welcome/steps-frame.tsx'

function Act({ remote }: { readonly remote: RemoteAccess }) {
  if (remote.account === 'in')
    return (
      <Button look="ink" onClick={() => remote.set(true)}>
        {REMOTE_WORDS.turnOn}
      </Button>
    )
  return remote.account === 'signing' ? (
    <p className="lx-quiet">{REMOTE_WORDS.signingIn}</p>
  ) : (
    <Button look="ink" onClick={remote.signIn}>
      {REMOTE_WORDS.signInToTurnOn}
    </Button>
  )
}

export function RemoteStep({ remote }: { readonly remote: RemoteAccess }) {
  if (remote.on)
    return (
      <>
        <StepWords
          title="Remote Access Is On"
          lead={
            remote.address === null
              ? 'Sign in with this account on your phone to reach this computer.'
              : 'Open the address on your phone, or point its camera at the code, and sign in with this account.'
          }
        />
        {remote.address === null ? null : <AddressCode address={remote.address} />}
      </>
    )
  return (
    <>
      <ProductPicture product="mobile" size="hero" live />
      <StepWords
        title={REMOTE_WORDS.name}
        lead={remote.account === 'in' ? REMOTE_WORDS.what : REMOTE_WORDS.needsAccount}
      />
      <Act remote={remote} />
      {remote.problem === null ? null : (
        <p className="lx-quiet" role="alert">
          {remote.problem}
        </p>
      )}
    </>
  )
}
