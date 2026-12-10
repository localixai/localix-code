/**
 * The Localix Account: a new device asking to join, asked in the ui's one dialog over whatever
 * is on the screen (it needs the person now, wherever they are); the account's row on the
 * localixd panel; and its page: the sign-in while signed out or signing in, who is signed in and
 * the account's devices once signed in. Every word of state is localixd's
 * (`LocalixAccountView`); every act is an intent the core sends it.
 */
import type { AccountState, JoinRequestView, LocalixAccountView } from '@localix-code/contracts'
import type { ReactNode } from 'react'

import { Button } from '../controls/button.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { useHost } from '../host.tsx'
import { platformSaid } from './account-device.tsx'
import { FactRow, Group, Page, Row } from './daemon-rows.tsx'

/**
 * A new device asking to join, as the ui's one dialog: allow it with the six digits it shows, or
 * deny it. Until the new device shows its code there is nothing to type, and the dialog waits.
 */
function JoinAsk(props: { readonly request: JoinRequestView }) {
  const host = useHost()
  const { rid, name, ready } = props.request
  return (
    <Dialog
      open
      tone="neutral"
      icon="shield"
      title={`Allow ${name}?`}
      detail={
        ready
          ? `Type the code shown on ${name}. Allow only a device you are setting up yourself: it gets the same access as this one.`
          : `Waiting for ${name} to show its code…`
      }
      yes="Allow"
      no="Deny"
      {...(ready ? { field: { label: `Code on ${name}`, value: '', code: 6 } } : {})}
      busy={!ready}
      onYes={(code) => (code ? host.post({ type: 'device.approve', rid, code }) : undefined)}
      onClose={() => host.post({ type: 'device.deny', rid })}
    />
  )
}

/** The first request waiting, asked over the screen; the next one after it is answered. */
export function JoinAsks(props: { readonly account: LocalixAccountView }) {
  const request = props.account.requests[0]
  // A request that becomes ready is asked afresh: its field appears and takes the keys.
  return request ? (
    <JoinAsk key={`${request.rid}-${String(request.ready)}`} request={request} />
  ) : null
}

/** What the account's row says beside its name, by where the sign-in stands. */
const ROW_SAID: Readonly<Record<AccountState, (account: LocalixAccountView) => string>> = {
  signedIn: (account) => account.email ?? account.name ?? '',
  signingIn: () => 'Signing in',
  needsLogin: () => 'Sign in again',
  signedOut: () => 'Signed out',
}

/** The account's row on the panel's first page. */
export function AccountRow(props: {
  readonly account: LocalixAccountView
  readonly open: () => void
}) {
  const { account } = props
  return (
    <Group>
      <Row name="Localix Account" value={ROW_SAID[account.state](account)} open={props.open} />
    </Group>
  )
}

/** Signed out, or asked to sign in again: the two ways in. */
function SignIn(props: { readonly said: string }) {
  const host = useHost()
  return (
    <>
      <p className="lx-dpage-said">{props.said}</p>
      <div className="lx-dpage-acts">
        <Button look="quiet" onClick={() => host.post({ type: 'account.signin', how: 'code' })}>
          Sign In with a Code
        </Button>
        <Button look="ink" onClick={() => host.post({ type: 'account.signin', how: 'browser' })}>
          Sign In
        </Button>
      </div>
    </>
  )
}

/** A sign-in begun: the page to open, and the code to type there for a sign-in by code. */
function SigningIn(props: { readonly attempt: NonNullable<LocalixAccountView['attempt']> }) {
  const host = useHost()
  const { url, userCode } = props.attempt
  return (
    <>
      <p className="lx-dpage-said">
        {userCode
          ? 'Open this page on any device and type the code there.'
          : 'Finish signing in in your browser.'}
      </p>
      <Group>
        <FactRow name="Page" value={url} />
        {userCode ? <FactRow name="Code" value={userCode} /> : null}
      </Group>
      <div className="lx-dpage-acts">
        <Button look="quiet" onClick={() => host.post({ type: 'account.signin.cancel' })}>
          Cancel
        </Button>
        <a className="lx-button lx-button-ink" href={url} target="_blank" rel="noreferrer">
          <span className="lx-button-label">Open Sign-In Page</span>
        </a>
      </div>
    </>
  )
}

/** Signed in: who, the account's devices (each opens its own page), and Sign Out. */
function SignedIn(props: {
  readonly account: LocalixAccountView
  readonly openDevice: (id: string) => void
}) {
  const host = useHost()
  const { account } = props
  const code = account.joining?.code
  return (
    <>
      <Group>
        <FactRow name="Signed in as" value={account.email ?? account.name ?? ''} />
      </Group>
      {account.joining ? (
        <p className="lx-dpage-said">
          {code
            ? `Type ${code} on a device of your account to let this machine in.`
            : 'This machine asked to join your account. A device of the account will show its code.'}
        </p>
      ) : null}
      {account.devices.length > 0 ? (
        <Group head="Devices">
          {account.devices.map((device) => (
            <Row
              key={device.id}
              name={device.name}
              value={device.here ? 'This machine' : platformSaid(device.platform)}
              open={() => props.openDevice(device.id)}
            />
          ))}
        </Group>
      ) : null}
      {account.fingerprint ? (
        <p className="lx-dgroup-note">Every device of this account shows {account.fingerprint}.</p>
      ) : null}
      <div className="lx-dpage-acts">
        <Button look="quiet" onClick={() => host.post({ type: 'account.signout' })}>
          Sign Out
        </Button>
      </div>
    </>
  )
}

type Shown = { readonly account: LocalixAccountView; readonly openDevice: (id: string) => void }

const OUT_SAID = 'Sign in to reach this machine from your other devices.'

/** What the account's page holds, by where the sign-in stands. */
const BODY: Readonly<Record<AccountState, (shown: Shown) => ReactNode>> = {
  signedIn: (shown) => <SignedIn account={shown.account} openDevice={shown.openDevice} />,
  signingIn: (shown) =>
    shown.account.attempt ? (
      <SigningIn attempt={shown.account.attempt} />
    ) : (
      <SignIn said={OUT_SAID} />
    ),
  needsLogin: () => <SignIn said="The account asks localixd to sign in again." />,
  signedOut: () => <SignIn said={OUT_SAID} />,
}

/** The account's page, as the sign-in stands. */
export function AccountPage(props: {
  readonly account: LocalixAccountView
  readonly openDevice: (id: string) => void
  readonly back: () => void
}) {
  const { account } = props
  return (
    <Page title="Localix Account" back={props.back}>
      {BODY[account.state]({ account, openDevice: props.openDevice })}
      {account.problem ? <p className="lx-dpage-said">{account.problem}</p> : null}
    </Page>
  )
}
