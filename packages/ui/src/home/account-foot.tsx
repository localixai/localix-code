/**
 * The Localix Account at the foot of the chats, where the host has no place of its own for it
 * (`Slots.ownAccount`), or in a bar (the web's
 * foot): signed in, the
 * person's picture (else their initial) and name, a press opening a menu over the row with
 * Manage Account… (the account's page at its issuer) and Sign Out; signed out, Sign In, which
 * opens the sign-in's page in the browser by itself (`sign-in-page.ts`); while it waits, Signing
 * In…, a press opening that page again. A sign-in ends by itself (it is done, or localixd's time
 * for it runs out), so there is nothing to cancel. Every word of state is localixd's
 * (`LocalixAccountView`); every act is an intent.
 * Until localixd has said anything of the account the row waits, quiet and at its size: "Sign In"
 * is for a page that truly has no account, never one still reading it.
 */
import type { AccountState, LocalixAccountView } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'
import type { ReactNode } from 'react'

import { Menu } from '../controls/menu.tsx'
import { SkeletonBar } from '../controls/skeleton.tsx'
import type { ListEntry } from '../controls/option-list.tsx'
import { useHost } from '../host.tsx'
import { Icon } from '../icons/icon.tsx'
import { useSlots } from '../slots.tsx'
import { openPage } from '../lib/open-page.ts'
import { beginSignIn, useSignInPage } from './sign-in-page.ts'

/** Who is signed in, by the first of the name, the login and the email that says anything. */
export function shownName(account: LocalixAccountView): string | null {
  const said = [account.name, account.login, account.email].find((one) => one?.trim())
  return said?.trim() ?? null
}

/** Up to two letters of a name: its first word's and its last word's, as the account's own page
 *  draws a person with no picture ("Ana Lima" is AL, "ana" is A). */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/u).filter(Boolean)
  const letters = [words[0], words.length > 1 ? words.at(-1) : undefined]
    .map((word) => (word ? Array.from(word)[0] : undefined))
    .filter((letter): letter is string => letter !== undefined)
  return letters.join('').toLocaleUpperCase()
}

/** The person's picture, else their initials on a quiet disc. */
export function Avatar(props: { readonly account: LocalixAccountView; readonly name: string }) {
  const { picture } = props.account
  return picture ? (
    <img className="lx-acct-pic" src={picture} alt="" />
  ) : (
    <span className="lx-acct-pic lx-acct-initial" aria-hidden="true">
      {initialsOf(props.name)}
    </span>
  )
}

/** Where the account's control stands: a row at the foot of the chats, a quiet button in a bar
 *  (the web's foot), or the picture alone at the foot of a rail (as the account cabinet's), its
 *  name its tooltip; the same control either way. */
type AcctSize = 'foot' | 'bar' | 'rail'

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
          aria-label={props.size === 'rail' ? props.label : undefined}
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

/** A sign-in begun: its page opened by itself; a press opens it again. */
function SigningIn(props: { readonly account: LocalixAccountView; readonly size: AcctSize }) {
  const host = useHost()
  const url = props.account.attempt?.url ?? null
  useSignInPage(url)
  return (
    <button
      type="button"
      className="lx-acct"
      data-size={props.size}
      title="Open the sign-in page again"
      aria-label={props.size === 'rail' ? 'Signing In…' : undefined}
      onClick={() => (url === null ? beginSignIn(host, 'browser') : openPage(url))}
    >
      <span className="lx-acct-glyph">
        <Icon name="person" />
      </span>
      <span className="lx-acct-name lx-acct-quiet">Signing In…</span>
    </button>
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
      title={props.size === 'rail' ? props.words : undefined}
      aria-label={props.size === 'rail' ? props.words : undefined}
      onClick={() => beginSignIn(host, 'browser')}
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

/** Whether localixd has said anything of the account: before, it is the view's `NO_ACCOUNT`. */
export const accountRead = (account: LocalixAccountView): boolean => account !== NO_ACCOUNT

/** The row while the account is read: its place and size kept, its picture and name waiting
 *  as the kit's skeleton (the picture alone at a rail's foot), nothing said yet. */
function Reading({ size }: { readonly size: AcctSize }) {
  return (
    <div className="lx-acct" data-size={size} aria-busy="true" aria-label="Account">
      <span className="lx-acct-glyph">
        <SkeletonBar width="100%" height={24} round />
      </span>
      {size === 'rail' ? null : <SkeletonBar width="45%" height={10} />}
    </div>
  )
}

/** The row for the account as localixd has it, or the quiet wait before it has said. */
const rowOf = (account: LocalixAccountView, size: AcctSize): ReactNode =>
  accountRead(account) ? ROWS[account.state](account, size) : <Reading size={size} />

/** The account's row at the foot of the chats, unless the host shows it in its own place. */
export function AccountFoot(props: { readonly account: LocalixAccountView }) {
  if (useSlots().ownAccount) return null
  return <div className="lx-acct-foot">{rowOf(props.account, 'foot')}</div>
}

/** The account as a quiet button in a bar, or its picture alone at a rail's foot, its menu
 *  opening above it. */
export function AccountButton(props: {
  readonly account: LocalixAccountView
  readonly place?: 'bar' | 'rail'
}) {
  return rowOf(props.account, props.place ?? 'bar')
}
