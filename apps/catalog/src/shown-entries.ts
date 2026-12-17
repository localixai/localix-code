/**
 * How the screens' frames show their state (`entries.ts`): a story whose name alone would not say
 * what it shows gets its label, and the controls its frame presses in turn or points at once drawn
 * (`frame.tsx`), so each frame shows the state it is named for.
 */

/** How a frame shows its state once drawn (`frame.tsx`): the controls it presses in turn, each by
 *  the start of its name, and the one it points at. */
export interface Shown {
  readonly label?: string
  readonly press?: readonly string[]
  readonly point?: string
}

/** The account's own section of Settings, where a story of the account shows it. */
const ACCOUNT: readonly string[] = ['Settings', 'Localix Account']
/** The model picker on Localix CLI, the agent the sign-in stories leave signed out. */
const ON_LOCALIX_CLI: readonly string[] = ['Model:', 'Localix CLI']

/** Remote Access is a page of the agent's options, opened from the composer's row. */
const REMOTE: readonly string[] = ['Set how the agent works']

/** A story whose name alone would not show its state (owner 2026-12-14: «провалидировать
 *  полностью»: a frame showed its neighbour's state), or whose name reads badly as words. */
export const SHOWN: Readonly<Record<string, Shown>> = {
  'picker-signin': { label: 'Signed out', press: ON_LOCALIX_CLI },
  'picker-waiting': { label: 'Signing in', press: ON_LOCALIX_CLI },
  'picker-failed': { label: 'Sign-in failed', press: ON_LOCALIX_CLI },
  'picker-not-installed': { label: 'Agent not installed', press: ON_LOCALIX_CLI },
  'remote-off': { label: 'Remote Access, off, its page', press: [...REMOTE, 'Remote AccessOff'] },
  'remote-on': { label: 'Remote Access, on, its page', press: [...REMOTE, 'Remote AccessOn'] },
  'remote-signed-out': {
    label: 'Remote Access, signed out, its page',
    press: [...REMOTE, 'Remote AccessOff'],
  },
  'composer-risky': { label: 'Composer, full access named' },
  'composer-long-model': { label: 'Composer, a long model name' },
  'composer-few': { label: 'Composer, an agent with few options' },
  list: { label: 'Home' },
  'list-empty': { label: 'Home, nothing to review' },
  many: { label: 'Sessions, a thousand', press: ['Session history'] },
  'chats-empty': { label: 'Chats, empty workspace' },
  'chats-no-match': { label: 'Chats, no match' },
  'chats-others': { label: 'Chats, other sessions open', press: ['3 Other Sessions'] },
  'plan-silent': { press: ['Usage'] },
  account: { press: ACCOUNT },
  'account-signed-out': { label: 'Account, signed out', press: ACCOUNT },
  'account-signing-in': { label: 'Account, signing in', press: ACCOUNT },
  'account-request': { label: 'Account, a device asks' },
  'agents-work': { label: 'Agents, a device with the role Work' },
  'account-request-waiting': { label: 'Account, a device about to ask' },
  'chats-account': { label: 'Chats, account' },
  'chats-account-initial': { label: 'Chats, account without a picture' },
  'chats-signed-out': { label: 'Chats, signed out' },
  'chats-signing-in': { label: 'Chats, signing in' },
  'agents-signin-page': { label: 'A page to open, back to the machine' },
  'agents-signin-code': { label: 'A device code' },
  'agents-signin-menu': { label: 'A program that asks on its screen' },
  'agents-signin-checking': { label: 'Ended, the agent is asked' },
  'agents-signin-silent': { label: 'Ended, the agent cannot say' },
  'agents-signin-out': { label: 'Ended, still signed out' },
  'agents-registry-long': { label: 'Agents, the whole registry' },
  'agents-signin-refused': { label: 'The agent refused the sign-in' },
  'agents-signin-unsaid': { label: 'Its own sign-in answered, the agent cannot say' },
  'agents-signin-unknown': { label: 'Ways not told yet, cannot say' },
  'daemon-log': { label: 'Daemon, its log', press: ['Advanced', 'Log'] },
  'daemon-log-long': { label: 'Daemon, a long log over midnight', press: ['Advanced', 'Log'] },
  'daemon-log-reading': { label: 'Daemon, its log being read', press: ['Advanced', 'Log'] },
  'daemon-log-empty': { label: 'Daemon, an empty log', press: ['Advanced', 'Log'] },
  'daemon-log-missed': {
    label: 'Daemon, a log with earlier lines not kept',
    press: ['Advanced', 'Log'],
  },
}
