/**
 * The window's own Localix Account in Settings, where the host signs in itself
 * (`MachinesSlot.account`, a browser). Signed in: who, at the top (the picture, else the
 * initials, the name and the address the account shows); this device's place in the account in
 * words (in it; waiting for approval, with where to allow it and the code once there is one; not
 * let in and why, with the way to ask again; or the account not answering, which says nothing of
 * the device, with Try Again); the account's own page at its issuer; and Sign Out.
 * Signed out, one row offers Sign In; signing in, a quiet line. Every word of state is the host's
 * (`LocalixAccountView`); every act is an intent.
 */
import type { AccountState, LocalixAccountView, TrustStanding } from '@localix-code/contracts'
import { SettingsItemRow, SettingsRow, SettingsSection } from '@localix-code/ui-kit'
import type { ReactNode } from 'react'

import { Button } from '../controls/button.tsx'
import { accountRead, Avatar, shownName } from '../home/account-foot.tsx'
import { Row } from '../home/daemon-rows.tsx'
import { useHost } from '../host.tsx'
import { usePhoneWindow } from '../lib/screen.ts'
import { useSlots } from '../slots.tsx'

const SIGN_IN_SAID = 'Sign in to see your account’s machines here.'

/** Where this device stands in the account: the word at its row's end (none while the account
 *  itself cannot say), what is said under its name, and the way on where there is one. */
interface Standing {
  readonly word: string | null
  readonly said: string | undefined
  readonly again: string | null
}

/** The standings in which a problem is this device's own: it was not let in. Any other problem
 *  is the account's (it does not answer), and says nothing of the device. */
const KEPT_OUT: { readonly [S in TrustStanding]: boolean } = {
  unknown: false,
  member: false,
  outside: true,
  joining: false,
  conflict: true,
  split: true,
}

function standingOf(account: LocalixAccountView): Standing {
  const { joining, problem } = account
  if (joining)
    return {
      word: 'Waiting for approval',
      said:
        joining.code === null
          ? 'Allow it in Localix Code on one of your computers.'
          : `Allow it on one of your computers when it shows ${joining.code}.`,
      again: null,
    }
  if (problem && KEPT_OUT[account.standing])
    return { word: 'Not allowed', said: problem, again: 'Ask Again' }
  if (problem) return { word: null, said: problem, again: 'Try Again' }
  return { word: 'In your account', said: undefined, again: null }
}

function Out(props: { readonly said: string; readonly words: string }) {
  const host = useHost()
  return (
    <SettingsSection>
      <SettingsItemRow title="Localix Account" detail={props.said}>
        <Button look="quiet" onClick={() => host.post({ type: 'account.signin', how: 'browser' })}>
          {props.words}
        </Button>
      </SettingsItemRow>
    </SettingsSection>
  )
}

/** Who is signed in: the picture, the name, and the address where it says more than the name. */
function Profile(props: { readonly account: LocalixAccountView; readonly name: string }) {
  const { account, name } = props
  return (
    <div className="lx-profile">
      <Avatar account={account} name={name} />
      <span className="lx-profile-text">
        <span className="lx-profile-name">{name}</span>
        {account.email && account.email !== name ? (
          <span className="lx-profile-email">{account.email}</span>
        ) : null}
      </span>
    </div>
  )
}

/** This device's row: its name, what is said of it, and where it stands or the way on. */
function DeviceRow(props: { readonly standing: Standing; readonly self: string }) {
  const host = useHost()
  const { standing } = props
  return (
    <SettingsRow inline label={props.self} hint={standing.said}>
      <span className="lx-settings-actions">
        {standing.word === null ? null : (
          <span className="lx-profile-standing" role="status">
            {standing.word}
          </span>
        )}
        {standing.again === null ? null : (
          <Button
            look="quiet"
            onClick={() => host.post({ type: 'account.signin', how: 'browser' })}
          >
            {standing.again}
          </Button>
        )}
      </span>
    </SettingsRow>
  )
}

const MANAGE_SAID = 'Your profile and the ways you sign in.'
const OUT_SAID = 'Your computers keep running.'

/** The account's own page and Sign Out: with a pointer, each a row with its button; under a
 *  finger the row itself is the button (Sign Out in the error tone), so nothing is said twice. */
function Acts(props: { readonly issuer: string | null }) {
  const host = useHost()
  const phone = usePhoneWindow()
  const { issuer } = props
  const signOut = () => host.post({ type: 'account.signout' })
  if (phone)
    return (
      <>
        {issuer ? (
          <Row
            name="Manage Account"
            detail={MANAGE_SAID}
            open={() => window.open(issuer, '_blank', 'noopener,noreferrer')}
          />
        ) : null}
        <Row name="Sign Out" detail={OUT_SAID} danger open={signOut} />
      </>
    )
  return (
    <>
      {issuer ? (
        <SettingsRow inline label="Manage account" hint={MANAGE_SAID}>
          <a className="lx-button lx-button-quiet" href={issuer} target="_blank" rel="noreferrer">
            <span className="lx-button-label">Manage…</span>
          </a>
        </SettingsRow>
      ) : null}
      <SettingsRow inline label="Sign out" hint={OUT_SAID}>
        <Button look="quiet" onClick={signOut}>
          Sign Out
        </Button>
      </SettingsRow>
    </>
  )
}

function In(props: { readonly account: LocalixAccountView; readonly name: string }) {
  const self = useSlots().machines?.self ?? 'This device'
  const { account } = props
  return (
    <>
      <Profile account={account} name={props.name} />
      <SettingsSection>
        <DeviceRow standing={standingOf(account)} self={self} />
        <Acts issuer={account.issuer} />
      </SettingsSection>
    </>
  )
}

/** What each state of the sign-in shows. */
const PAGES: Readonly<Record<AccountState, (account: LocalixAccountView) => ReactNode>> = {
  signedOut: (account) => <Out said={account.problem ?? SIGN_IN_SAID} words="Sign In" />,
  needsLogin: (account) => <Out said={account.problem ?? SIGN_IN_SAID} words="Sign In Again" />,
  // Signing in: it goes on by itself, or ends by itself; nothing to cancel.
  signingIn: () => (
    <SettingsSection>
      <SettingsItemRow title="Localix Account" detail="Signing in…" />
    </SettingsSection>
  ),
  signedIn: (account) => {
    const name = shownName(account)
    return name === null ? (
      <Out said={SIGN_IN_SAID} words="Sign In" />
    ) : (
      <In account={account} name={name} />
    )
  },
}

/** The account's page, once the host has said anything of it; nothing before. */
export function OwnAccount(props: { readonly account: LocalixAccountView }) {
  const { account } = props
  return accountRead(account) ? PAGES[account.state](account) : null
}
