/**
 * Sign-in put off (TERM-162): a host whose window has machines of its own (the Mac's localixd,
 * the phone's own servers) offers Not Now on its sign-in screen, and the choice is kept in the
 * host's own storage, so the next start opens the window at once. A session kept, or a sign-in's
 * answer coming back, goes first; the person asking to sign in from the window forgets it.
 */

/** The key in the host's own storage. */
const KEY = 'localix.sign-in-later'

/** Whether the sign-in was put off, and the two ways it changes. */
export interface SignInLater {
  readonly chosen: () => boolean
  readonly choose: () => void
  readonly forget: () => void
}

export function signInLater(
  store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): SignInLater {
  return {
    chosen: () => store.getItem(KEY) === '1',
    choose: () => store.setItem(KEY, '1'),
    forget: () => store.removeItem(KEY),
  }
}

/** Whether the window opens without the account now: put off, with no session kept and no
 *  sign-in asked for. */
export const putOff = (
  later: SignInLater,
  account: { readonly expected: boolean; readonly asked: boolean },
): boolean => later.chosen() && !account.expected && !account.asked
