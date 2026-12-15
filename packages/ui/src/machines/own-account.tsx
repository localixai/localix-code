/**
 * The window's own Localix Account as a row of the machines list, where the host signs in itself
 * (`MachinesSlot.account`, a browser): the account whose machines the list shows, so it stands
 * with them, whether or not a machine is reached. Signed out, Sign In; signing in, a quiet line; signed
 * in, who with Sign Out, the code to approve while this device waits to join, and what stands in
 * the way (the account not answering) with Try Again. Every word of state is the host's
 * (`LocalixAccountView`); every act is an intent.
 */
import type { AccountState, LocalixAccountView } from '@localix-code/contracts'
import { SettingsItemRow } from '@localix-code/ui-kit'
import type { ReactNode } from 'react'

import { Button } from '../controls/button.tsx'
import { accountRead, shownName } from '../home/account-foot.tsx'
import { useHost } from '../host.tsx'

const OUT = 'Sign in to see your account’s machines here.'

/** What the row says under the account's name while signed in. */
function inSaid(account: LocalixAccountView, name: string): string {
  const { joining } = account
  if (joining)
    return joining.code === null
      ? 'Waiting for a machine of your account…'
      : `Approve ${joining.code} on a machine of your account.`
  if (account.problem) return account.problem
  // No address known (the issuer gave none): said plainly, never the account's name twice.
  return account.email && account.email !== name ? account.email : 'Signed in'
}

/** The row each state of the sign-in shows. */
const ROWS: Readonly<Record<AccountState, (account: LocalixAccountView) => ReactNode>> = {
  signedOut: (account) => <Out said={account.problem ?? OUT} words="Sign In" />,
  needsLogin: (account) => <Out said={account.problem ?? OUT} words="Sign In Again" />,
  signingIn: () => <Waiting />,
  signedIn: (account) => {
    const name = shownName(account)
    return name === null ? <Out said={OUT} words="Sign In" /> : <In account={account} name={name} />
  },
}

function Out(props: { readonly said: string; readonly words: string }) {
  const host = useHost()
  return (
    <SettingsItemRow title="Localix Account" detail={props.said}>
      <Button look="quiet" onClick={() => host.post({ type: 'account.signin', how: 'browser' })}>
        {props.words}
      </Button>
    </SettingsItemRow>
  )
}

/** Signing in: it goes on by itself, or ends by itself; nothing to cancel. */
function Waiting() {
  return <SettingsItemRow title="Localix Account" detail="Signing in…" />
}

function In(props: { readonly account: LocalixAccountView; readonly name: string }) {
  const host = useHost()
  const { account, name } = props
  return (
    <SettingsItemRow title={name} detail={inSaid(account, name)}>
      {account.problem ? (
        <Button look="quiet" onClick={() => host.post({ type: 'account.signin', how: 'browser' })}>
          Try Again
        </Button>
      ) : null}
      <Button look="quiet" onClick={() => host.post({ type: 'account.signout' })}>
        Sign Out
      </Button>
    </SettingsItemRow>
  )
}

/** The account's row, once the host has said anything of it; nothing before. */
export function OwnAccountRow(props: { readonly account: LocalixAccountView }) {
  const { account } = props
  return accountRead(account) ? ROWS[account.state](account) : null
}
