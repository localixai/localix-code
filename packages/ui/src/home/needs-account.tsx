/**
 * The one way a thing that needs the Localix Account stands while the account is not signed in
 * (TERM-162): a person can put the sign-in off, so nothing that needs it is hidden. The thing is
 * drawn as it is, out of reach (a disabled fieldset: none of its controls takes a press, a key or
 * the focus), with one line under it saying the account is needed and the account's own Sign In…;
 * while a sign-in runs the line says so and offers nothing. Signed in, the thing alone, as it is.
 * Every place that needs the account wraps its control in this, never a copy of the line.
 */
import type { AccountState } from '@localix-code/contracts'
import type { ReactNode } from 'react'

import { Button } from '../controls/button.tsx'

/** Where the Localix Account stands, as a thing that needs it reads it. */
export type AccountNeed = 'in' | 'signing' | 'out'

/** Each sign-in state as what needs the account reads it. */
export const ACCOUNT_NEED: { readonly [S in AccountState]: AccountNeed } = {
  signedOut: 'out',
  signingIn: 'signing',
  signedIn: 'in',
  needsLogin: 'out',
}

/** Where the account stands and its sign-in, as a place that needs it is given them. */
export interface AccountAsk {
  readonly need: AccountNeed
  readonly signIn: () => void
}

/** Every word the line says. */
export const NEEDS_ACCOUNT_WORDS = { signIn: 'Sign In…', signingIn: 'Signing in…' } as const

export function NeedsAccount(props: {
  readonly account: AccountNeed
  /** What signing in gives here, a sentence (`Sign in to your Localix Account to …`). */
  readonly why: string
  /** The account's own sign-in. */
  readonly signIn: () => void
  /** The thing that needs the account; none, the line alone (a place whose ways need nothing of
   *  the account, only what comes after them does). */
  readonly children?: ReactNode
}) {
  if (props.account === 'in') return <>{props.children}</>
  const signing = props.account === 'signing'
  return (
    <div className="lx-needs-account">
      {props.children === undefined ? null : (
        <fieldset disabled className="lx-needs-account-what">
          {props.children}
        </fieldset>
      )}
      <div className="lx-needs-account-line">
        <p className="lx-needs-account-why" aria-live="polite">
          {signing ? NEEDS_ACCOUNT_WORDS.signingIn : props.why}
        </p>
        {signing ? null : <Button onClick={props.signIn}>{NEEDS_ACCOUNT_WORDS.signIn}</Button>}
      </div>
    </div>
  )
}
