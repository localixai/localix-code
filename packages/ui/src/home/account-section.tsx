/**
 * The Localix Account: a new device asking to join, asked in the ui's one dialog over whatever
 * is on the screen (it needs the person now, wherever they are); and Settings' Localix Account
 * where localixd signs in: the sign-in while signed out or signing in (its page opening by
 * itself, `sign-in-page.ts`, and ending by itself, nothing to cancel), who is signed in once
 * signed in, with the way to the account's own page at its issuer, where its devices are kept
 * (the clients list none of their own). Every word of state is localixd's
 * (`LocalixAccountView`); every act is an intent the core sends it.
 */
import type {
  AccountState,
  DeviceRole,
  JoinRequestView,
  LocalixAccountView,
  ShellRule,
} from '@localix-code/contracts'
import { SettingsNotice, SettingsRow } from '@localix-code/ui-kit'
import type { ReactNode } from 'react'
import { useState } from 'react'

import { Button } from '../controls/button.tsx'
import { ChoiceField } from '../controls/choice-field.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { Fold } from '../controls/fold.tsx'
import { useHost } from '../host.tsx'
import { usePhoneWindow } from '../lib/screen.ts'
import { ROLES, SHELLS } from '../machines/device-roles.ts'
import { FactRow, Group, Row } from './daemon-rows.tsx'
import { putJoinAway, useJoinsAway, useJoinsHeld } from './join-hold.ts'
import { beginSignIn, useSignInPage } from './sign-in-page.ts'

/** What a device let in may do until limited: everything, as the machine itself, terminal included. */
const ALL = { role: 'owner', shell: 'allow' } as const

/**
 * What the device may do on the machine it is let in from: everything, said in one quiet line, or,
 * under Limit this device…, its role (View, Work, Manage) and its terminal rule (Ask, Always,
 * Never), Manage and Always until chosen otherwise. On the account's other machines it has no role
 * until one of them gives it.
 */
function JoinLimit(props: {
  readonly machine: string
  readonly role: DeviceRole
  readonly shell: ShellRule
  readonly pick: (change: { role?: DeviceRole; shell?: ShellRule }) => void
}) {
  return (
    <>
      <p className="lx-dialog-detail">{`It will be able to do everything on ${props.machine}, a terminal included.`}</p>
      <Fold summary="Limit this device…">
        <ChoiceField
          label={`On ${props.machine}`}
          choices={ROLES}
          value={props.role}
          pick={(role) => props.pick({ role })}
        />
        <ChoiceField
          label="Terminal"
          choices={SHELLS}
          value={props.shell}
          pick={(shell) => props.pick({ shell })}
        />
      </Fold>
    </>
  )
}

/**
 * A new device asking to join, as the ui's one dialog: add it with the six digits it shows, or
 * deny it by Deny alone. Under the code, what it may do there (`JoinLimit`): everything unless
 * the person limits it. Escape, the close and a press outside only put the question away
 * (`away`): the request stays waiting, its row in the Event Center shows the question again, and
 * a person who closed a dialog by habit has refused nothing. Until the new device shows its code
 * there is nothing to type, and the dialog waits.
 */
function JoinAsk(props: {
  readonly request: JoinRequestView
  /** The machine the device is let in from, by its name. */
  readonly machine: string
  readonly away: () => void
}) {
  const host = useHost()
  const { rid, name, ready } = props.request
  const [grant, setGrant] = useState<{ role: DeviceRole; shell: ShellRule }>(ALL)

  return (
    <Dialog
      open
      tone="neutral"
      icon="shield"
      title={`Add ${name} to Your Account?`}
      detail={
        ready
          ? `Type the code shown on ${name}. Add only a device you are setting up yourself.`
          : `Waiting for ${name} to show its code…`
      }
      yes="Add"
      no="Deny"
      {...(ready ? { field: { label: `Code on ${name}`, value: '', code: 6 } } : {})}
      {...(ready
        ? {
            body: (
              <JoinLimit
                machine={props.machine}
                {...grant}
                pick={(change) => setGrant({ ...grant, ...change })}
              />
            ),
          }
        : {})}
      busy={!ready}
      onYes={(code) =>
        code ? host.post({ type: 'device.approve', rid, code, ...grant }) : undefined
      }
      onNo={() => host.post({ type: 'device.deny', rid })}
      onClose={props.away}
    />
  )
}

/** A request as one question: it is another once its code is there to type. */
const keyOf = (request: JoinRequestView) => `${request.rid}-${String(request.ready)}`

/** The first request waiting, asked over the screen; the next one after it is answered. A flow
 *  that lets the new device in itself (Add Another Computer) holds them meanwhile. */
export function JoinAsks(props: {
  readonly account: LocalixAccountView
  /** The machine in use, by its name. */
  readonly machine: string
}) {
  const held = useJoinsHeld()
  const away = useJoinsAway()
  // A request that becomes ready is asked afresh (its field appears and takes the keys), one put
  // away before its code came included.
  const request = held ? undefined : props.account.requests.find((each) => !away.has(keyOf(each)))
  return request ? (
    <JoinAsk
      key={keyOf(request)}
      request={request}
      machine={props.machine}
      away={() => putJoinAway(keyOf(request))}
    />
  ) : null
}

/** Signed out, or asked to sign in again: the two ways in, beside what signing in is for. */
function SignIn(props: { readonly said: string }) {
  const host = useHost()
  return (
    <Group>
      <SettingsRow label="Not signed in" hint={props.said}>
        <span className="lx-settings-actions">
          <Button look="quiet" onClick={() => beginSignIn(host, 'code')}>
            Sign In with a Code
          </Button>
          <Button look="ink" onClick={() => beginSignIn(host, 'browser')}>
            Sign In
          </Button>
        </span>
      </SettingsRow>
    </Group>
  )
}

/** A sign-in begun: the page, opened by itself for one in this browser (`sign-in-page.ts`) and
 *  again from here, and the code to type there for a sign-in by code. It ends by itself (done,
 *  or localixd's time for it run out), so there is nothing to cancel. */
function SigningIn(props: { readonly attempt: NonNullable<LocalixAccountView['attempt']> }) {
  const { url, userCode } = props.attempt
  useSignInPage(url)
  return (
    <Group>
      <SettingsRow
        label="Signing in"
        hint={
          userCode
            ? 'Open the sign-in page on any device and type the code there.'
            : 'Finish signing in in your browser.'
        }
      >
        <span className="lx-settings-actions">
          <a
            className="lx-button lx-button-ink"
            href={url}
            target="_blank"
            rel="noreferrer"
            data-lx-asked=""
          >
            <span className="lx-button-label">Open Sign-In Page</span>
          </a>
        </span>
      </SettingsRow>
      <FactRow name="Sign-in page" value={url} />
      {userCode ? <FactRow name="Code" value={userCode} /> : null}
    </Group>
  )
}

/** What a machine joining the account waits for, said in its row. */
const joinSaid = (code: string | null | undefined) =>
  code
    ? `Type ${code} on a device of your account to let this computer in.`
    : 'This computer asked to join your account. A device of the account will show its code.'

/** Signed in: who, the machine joining where it is, the account's own page (its name, password
 *  and devices are kept there) and Sign Out, each a row with its words and its button; under a
 *  finger the row itself is the button (Sign Out in the error tone), so nothing is said twice. */
function SignedIn(props: { readonly account: LocalixAccountView }) {
  const host = useHost()
  const phone = usePhoneWindow()
  const { account } = props
  const issuer = account.issuer
  const signOut = () => host.post({ type: 'account.signout' })
  const shownName = account.name !== null && account.name !== account.email ? account.name : null
  return (
    <Group>
      {shownName === null ? null : (
        <FactRow name="Name" detail="The name your account goes by." value={shownName} />
      )}
      <FactRow
        name="Email"
        detail="The address you sign in with."
        value={account.email ?? account.name ?? ''}
      />
      {account.joining ? (
        <SettingsRow label="Joining your account" hint={joinSaid(account.joining.code)}>
          {null}
        </SettingsRow>
      ) : null}
      {phone && issuer ? (
        <Row
          name="Manage Account"
          detail="Manage your profile and sign-in methods."
          open={() => window.open(issuer, '_blank', 'noopener,noreferrer')}
        />
      ) : null}
      {phone ? (
        <Row
          name="Sign This Computer Out"
          detail="Your other devices stop reaching this computer. What is on it stays."
          danger
          open={signOut}
        />
      ) : null}
      {!phone && account.issuer ? (
        <SettingsRow inline label="Manage account" hint="Manage your profile and sign-in methods.">
          <a
            className="lx-button lx-button-quiet"
            href={account.issuer}
            target="_blank"
            rel="noreferrer"
          >
            <span className="lx-button-label">Manage…</span>
          </a>
        </SettingsRow>
      ) : null}
      {phone ? null : (
        <SettingsRow
          inline
          label="Sign out"
          hint="Your other devices stop reaching this computer. What is on it stays."
        >
          <Button look="quiet" onClick={signOut}>
            Sign This Computer Out
          </Button>
        </SettingsRow>
      )}
    </Group>
  )
}

type Shown = { readonly account: LocalixAccountView }

const OUT_SAID = 'Sign in to reach this computer from your other devices.'

/** What the account's page holds, by where the sign-in stands. */
const BODY: Readonly<Record<AccountState, (shown: Shown) => ReactNode>> = {
  signedIn: (shown) => <SignedIn account={shown.account} />,
  signingIn: (shown) =>
    shown.account.attempt ? (
      <SigningIn attempt={shown.account.attempt} />
    ) : (
      <SignIn said={OUT_SAID} />
    ),
  needsLogin: () => <SignIn said="The account asks this computer to sign in again." />,
  signedOut: () => <SignIn said={OUT_SAID} />,
}

/** The account as the sign-in stands, Settings' Localix Account section where localixd signs in. */
export function AccountBody(props: { readonly account: LocalixAccountView }) {
  const { account } = props
  return (
    <>
      {BODY[account.state]({ account })}
      {account.problem ? <SettingsNotice>{account.problem}</SettingsNotice> : null}
    </>
  )
}
