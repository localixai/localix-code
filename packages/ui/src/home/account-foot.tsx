/**
 * The Localix Account at the foot of the chats, where the host has no place of its own for it
 * (`Slots.ownAccount`), or in a bar (the web's
 * foot): signed in, the
 * person's picture (else their initial) and name, a press opening a menu over the row with
 * Manage Account… (the account's page at its issuer) and Sign Out; signed out, Sign In, which
 * opens the sign-in in the browser; while it waits, Signing In…, whose menu opens the page again
 * or cancels. Every word of state is localixd's (`LocalixAccountView`); every act is an intent.
 */
import type { AccountState, LocalixAccountView } from '@localix-code/contracts'
import type { ReactNode } from 'react'

import { Menu } from '../controls/menu.tsx'
import type { ListEntry } from '../controls/option-list.tsx'
import { useHost } from '../host.tsx'
import { Icon } from '../icons/icon.tsx'
import { useSlots } from '../slots.tsx'

/** Who is signed in, by the first of the name, the login and the email that says anything. */
export function shownName(account: LocalixAccountView): string | null {
  const said = [account.name, account.login, account.email].find((one) => one?.trim())
  return said?.trim() ?? null
}

/** Opens a web address the way every link of the ui does, so each host opens it its own way. */
function openPage(url: string): void {
  const link = document.createElement('a')
  link.href = url
  link.target = '_blank'
  link.rel = 'noreferrer'
  link.click()
}

/** The picture localixd keeps, else the name's first letter on a quiet disc. */
function Avatar(props: { readonly account: LocalixAccountView; readonly name: string }) {
  const { picture } = props.account
  return picture ? (
    <img className="lx-acct-pic" src={picture} alt="" />
  ) : (
    <span className="lx-acct-pic lx-acct-initial" aria-hidden="true">
      {props.name.charAt(0).toUpperCase()}
    </span>
  )
}

/** Where the account's control stands: a row at the foot of the chats, or a quiet button in a
 *  bar (the web's foot), the same control either way. */
type AcctSize = 'foot' | 'bar'

/** A menu entry and what picking it does. */
interface Act extends ListEntry {
  readonly act: () => void
}

/** The row's button with a menu over it, each entry doing its own act. */
function MenuRow(props: {
  readonly size: AcctSize
  readonly label: string
  readonly acts: readonly Act[]
  readonly title?: string
  readonly children: ReactNode
}) {
  const { acts } = props
  return (
    <Menu
      label={props.label}
      side="top"
      align={props.size === 'bar' ? 'end' : 'start'}
      className="lx-acct-menu"
      entries={acts}
      pick={(entry) => acts.find((one) => one.id === entry.id)?.act()}
      trigger={(trigger) => (
        <button
          {...trigger}
          type="button"
          className="lx-acct"
          data-size={props.size}
          title={props.title}
        >
          {props.children}
          {props.size === 'foot' ? <Icon name="updown" /> : null}
        </button>
      )}
    />
  )
}

/** Signed in: the picture and name, and the menu headed by the email. */
function SignedIn(props: {
  readonly account: LocalixAccountView
  readonly name: string
  readonly size: AcctSize
}) {
  const host = useHost()
  const { account, name } = props
  const detail = account.email && account.email !== name ? account.email : null
  const { issuer } = account
  // The email heads the menu, as who the acts are for; it is no entry to pick.
  const acts: Act[] = [
    ...(issuer
      ? [{ id: 'manage', label: 'Manage Account…', group: detail, act: () => openPage(issuer) }]
      : []),
    {
      id: 'out',
      label: 'Sign Out',
      group: detail,
      act: () => host.post({ type: 'account.signout' }),
    },
  ]
  return (
    <MenuRow size={props.size} label="Localix Account" acts={acts} title={detail ?? name}>
      <Avatar account={account} name={name} />
      <span className="lx-acct-name">{name}</span>
    </MenuRow>
  )
}

/** A sign-in begun: its menu opens the page again or cancels it. */
function SigningIn(props: { readonly account: LocalixAccountView; readonly size: AcctSize }) {
  const host = useHost()
  const url = props.account.attempt?.url
  const acts: Act[] = [
    ...(url ? [{ id: 'page', label: 'Open Sign-In Page', act: () => openPage(url) }] : []),
    {
      id: 'cancel',
      label: 'Cancel Sign-In',
      act: () => host.post({ type: 'account.signin.cancel' }),
    },
  ]
  return (
    <MenuRow size={props.size} label="Sign-in" acts={acts}>
      <span className="lx-acct-glyph">
        <Icon name="person" />
      </span>
      <span className="lx-acct-name lx-acct-quiet">Signing In…</span>
    </MenuRow>
  )
}

/** Signed out, or asked to sign in again: one press opens the sign-in in the browser. */
function SignIn(props: { readonly words: string; readonly size: AcctSize }) {
  const host = useHost()
  return (
    <button
      type="button"
      className="lx-acct"
      data-size={props.size}
      onClick={() => host.post({ type: 'account.signin', how: 'browser' })}
    >
      <span className="lx-acct-glyph">
        <Icon name="person" />
      </span>
      <span className="lx-acct-name">{props.words}</span>
    </button>
  )
}

/** The control each state of the sign-in shows. */
const ROWS: Readonly<
  Record<AccountState, (account: LocalixAccountView, size: AcctSize) => ReactNode>
> = {
  signedIn: (account, size) => {
    const name = shownName(account)
    return name ? (
      <SignedIn account={account} name={name} size={size} />
    ) : (
      <SignIn words="Sign In" size={size} />
    )
  },
  signingIn: (account, size) => <SigningIn account={account} size={size} />,
  needsLogin: (_account, size) => <SignIn words="Sign In Again" size={size} />,
  signedOut: (_account, size) => <SignIn words="Sign In" size={size} />,
}

/** The account's row at the foot of the chats, unless the host shows it in its own place. */
export function AccountFoot(props: { readonly account: LocalixAccountView }) {
  if (useSlots().ownAccount) return null
  return <div className="lx-acct-foot">{ROWS[props.account.state](props.account, 'foot')}</div>
}

/** The account as a quiet button in a bar, its menu opening above it. */
export function AccountButton(props: { readonly account: LocalixAccountView }) {
  return ROWS[props.account.state](props.account, 'bar')
}
