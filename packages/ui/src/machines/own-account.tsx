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
import { useHost } from '../host.tsx'
import { useSlots } from '../slots.tsx'

const OUT = 'Sign in to see your account’s machines here.'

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
          ? 'Open Localix Code on a machine of your account to allow it.'
          : `Allow it on a machine of your account when it shows ${joining.code}.`,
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

function In(props: { readonly account: LocalixAccountView; readonly name: string }) {
  const host = useHost()
  const self = useSlots().machines?.self ?? 'This device'
  const { account } = props
  const standing = standingOf(account)
  return (
    <>
      <Profile account={account} name={props.name} />
      <SettingsSection>
        <SettingsRow inline label={self} hint={standing.said}>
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
        {account.issuer ? (
          <SettingsRow
            inline
            label="Manage account"
            hint="Your profile, the ways you sign in and your browsers, on the account’s own page."
          >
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
        <SettingsRow
          inline
          label="Sign out"
          hint="Signs this device out. Your machines keep running."
        >
          <Button look="quiet" onClick={() => host.post({ type: 'account.signout' })}>
            Sign Out
          </Button>
        </SettingsRow>
      </SettingsSection>
    </>
  )
}

/** What each state of the sign-in shows. */
const PAGES: Readonly<Record<AccountState, (account: LocalixAccountView) => ReactNode>> = {
  signedOut: (account) => <Out said={account.problem ?? OUT} words="Sign In" />,
  needsLogin: (account) => <Out said={account.problem ?? OUT} words="Sign In Again" />,
  // Signing in: it goes on by itself, or ends by itself; nothing to cancel.
  signingIn: () => (
    <SettingsSection>
      <SettingsItemRow title="Localix Account" detail="Signing in…" />
    </SettingsSection>
  ),
  signedIn: (account) => {
    const name = shownName(account)
    return name === null ? <Out said={OUT} words="Sign In" /> : <In account={account} name={name} />
  },
}

/** The account's page, once the host has said anything of it; nothing before. */
export function OwnAccount(props: { readonly account: LocalixAccountView }) {
  const { account } = props
  return accountRead(account) ? PAGES[account.state](account) : null
}
