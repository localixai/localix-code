/**
 * Open on Your Phone (TERM-150): the address a phone opens to reach this computer and its QR code,
 * in the ui's one dialog, with Done alone (nothing to decide). The code opens the address only; on
 * the phone the person signs in to the same account and sees the computer in their list.
 */
import { Dialog } from '../controls/dialog.tsx'
import { AddressCode } from './address-code.tsx'

export function PhoneOpen(props: {
  readonly open: boolean
  readonly close: () => void
  /** The host's account's address (`RemoteModel.address`). */
  readonly address: string
}) {
  return (
    <Dialog
      open={props.open}
      tone="neutral"
      icon="phone"
      title="Open on Your Phone"
      detail="Point your phone’s camera at the code, or open the address, and sign in with this account."
      yes="Done"
      solo
      body={<AddressCode address={props.address} />}
      onYes={props.close}
      onClose={props.close}
    />
  )
}
