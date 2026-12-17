/**
 * How a machine's link reads, in one vocabulary for every screen that says it (the machine's
 * page, About This Computer): one word and one line under it, from the connection's phase, the
 * way to the machine and where this device's joining of the account stands. A machine reached
 * from afar is "Connecting…", never "Starting…" (that is a localixd of this computer coming up);
 * a device not yet let in waits for approval, and one refused says why. A machine that answers
 * and gave this device no role says so, and where a role is given.
 */
import type { AccountState, ComputerStateKind, Phase, ViewState } from '@localix-code/contracts'

export interface MachineSaid {
  /** The state in a word or two. */
  readonly name: string
  /** The line under it where the state itself has one; null leaves the caller's own (its
   *  version, how long it is up). */
  readonly said: string | null
  /** The word for the link alone, as a fact row says it. */
  readonly link: string
  /** Nothing the person does here moves it: it waits on another device. */
  readonly waits: boolean
}

/** Each phase for a localixd of this computer, and for a machine reached from afar. */
const NEAR: { readonly [P in Phase]: string } = {
  starting: 'Starting…',
  ready: 'Running',
  missing: 'Not installed',
  failed: 'Not running',
  stopped: 'Stopped',
}
const FAR: { readonly [P in Phase]: string } = {
  starting: 'Connecting…',
  ready: 'Running',
  missing: 'Not installed',
  failed: 'Not reached',
  stopped: 'Offline',
}
const LINK: { readonly [P in Phase]?: string } = { ready: 'Connected' }

/** Whether the link is up: nothing of the account's joining is said over a machine that answers. */
const UP: { readonly [P in Phase]: boolean } = {
  starting: false,
  ready: true,
  missing: false,
  failed: false,
  stopped: false,
}

/** Whether the account's problem is of a person signed in (this device not let in), not of a
 *  sign-in that did not go. */
const IN: { readonly [S in AccountState]: boolean } = {
  signedOut: false,
  signingIn: false,
  signedIn: true,
  needsLogin: false,
}

const NO_ROLE = 'Not allowed yet'
const NO_ROLE_SAID = 'A device that manages this computer gives this one its role, in its Devices.'

export function machineSaid(state: ViewState, far: boolean): MachineSaid {
  const { phase } = state.connection
  const { account } = state
  const words = (far ? FAR : NEAR)[phase]
  const plain = { name: words, said: null, link: LINK[phase] ?? words, waits: false }
  // The machine answers and gave this device no role: it is reached, and nothing is offered
  // here until a device that manages it gives one.
  if (UP[phase] && state.connection.noRole === true)
    return { name: NO_ROLE, said: NO_ROLE_SAID, link: NO_ROLE, waits: true }
  if (!far || UP[phase]) return plain
  // A machine talks only to the devices its account's log holds: until this one is let in, the
  // link is not coming, and saying "Connecting…" would have a person wait for nothing.
  if (account.joining !== null) {
    const name = 'Waiting for approval'
    return {
      name,
      said: 'Allow this device in Localix Code on that computer',
      link: name,
      waits: true,
    }
  }
  if (IN[account.state] && account.problem !== null)
    return { name: 'Not allowed yet', said: account.problem, link: 'Not allowed yet', waits: false }
  return plain
}

/** What a computer's state says in a place that has nothing of it yet: a title, the one thing to
 *  do there (`name` is the computer's, `self` this device's: "this browser"), and the press that
 *  does it where this device can (its request to join brought back). TERM-150. */
interface Quiet {
  readonly title: string
  readonly hint: string
  readonly act?: 'Show Request' | 'Ask Again'
}

type Said = (name: string, self: string, seen: string | null) => Quiet

/** Each state's words; `ready` has none, since the place draws itself. */
export const WAIT_WORDS: { readonly [K in ComputerStateKind]: Said | null } = {
  ready: null,
  remote_off: (name) => ({
    title: 'Remote access is off',
    hint: `Turn it on in Localix Code on ${name}.`,
  }),
  offline: (name, _self, seen) => ({
    title: `${name} is offline`,
    hint: `Open Localix Code on ${name}.${seen === null ? '' : ` Last seen ${seen}.`}`,
  }),
  needs_update: (name) => ({
    title: `${name} needs an update`,
    hint: `Update Localix Code on ${name}.`,
  }),
  joining: (name, self) => ({
    title: `Waiting for ${name}`,
    hint: `Allow ${self} in Localix Code on ${name}.`,
    act: 'Show Request',
  }),
  not_let_in: (name, self) => ({
    title: `${name} did not let ${self} in`,
    hint: 'Ask again, and allow it there.',
    act: 'Ask Again',
  }),
}

/** A computer's state in a word or two, as its row in Settings › Computers says it. */
export const STATE_WORD: { readonly [K in ComputerStateKind]: string } = {
  ready: 'Online',
  remote_off: 'Remote access off',
  offline: 'Offline',
  needs_update: 'Needs an update',
  joining: 'Waiting for approval',
  not_let_in: 'Not allowed',
}
