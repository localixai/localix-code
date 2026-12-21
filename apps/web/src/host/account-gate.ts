/**
 * The way into the Web, as plain values a screen draws (`GateView`) and the few things a person
 * does there (`start`, `retry`, `signOut`): signed in to the account (one click per way the
 * issuer offers), the account's computers listed through the relay (on their link or away,
 * TERM-150), and the window opens onto them at once (`ready`): signed in, nothing else holds it.
 * A computer that admits by the account is reached as it is: no code, no request. Only where a
 * computer that admits by the account's trust log is on its link does this browser join that log,
 * behind the window (`enrol`, its code shown while a machine is asked, `null` before), once; the
 * window draws that as it goes, and the gate is `open` when it joined. With no such computer the
 * gate is open at once: there is nothing to enrol in, and nothing waits.
 * A step that does not go says why in a sentence a person reads, and waits for Try Again or Sign
 * Out. Out of reach, it also goes again on the page's own events that may bring the account back
 * (`wake`: the network back, the page shown again), never on a timer (LS-EVT-1); so does a sign-in
 * gone to the person's browser that the page is back from with no answer: the ways in again, with
 * nothing to cancel. A token the relay refuses is asked anew once; a session the account no longer
 * holds is the ways in again, said so, never "out of reach". The screens are the product's; this
 * file draws nothing.
 */
import type { Computer } from '@localix-code/contracts'
import { admitsByLog } from '@localix-code/contracts'
import type { Enrolled, Reach, Scope } from '@localix-code/transport-relay'

import type { Way } from './account-config.ts'
import type { AccountWay, SignedIn } from './account-port.ts'
import { SignInError } from './account-port.ts'
import { FORGED } from './sign-in.ts'

/** Where the gate stands. */
export type GateView =
  /** Signed out: one button per way; `refused` says why the last sign-in did not go. */
  | { readonly at: 'sign_in'; readonly ways: readonly Way[]; readonly refused: string | null }
  /** Signing in, or asking the relay: nothing to do but wait. `away`: the sign-in went to the
   *  person's own browser and the page stayed (an app); back with no answer, the ways in show
   *  again by themselves. */
  | { readonly at: 'working'; readonly away?: true }
  /** The window is open; whether the account's log holds this device is being read. Nothing is
   *  asked of the person yet: a device the log holds goes straight to `open`. */
  | { readonly at: 'checking' }
  /** The account's devices are asked to let this one in (a request went out): the machines'
   *  names, where Localix Code asks it, and the code to show once one of them took the request. */
  | {
      readonly at: 'enrol'
      readonly code: number | null
      readonly on: readonly string[]
      /** The moment (epoch ms) the request, and so the code, is good until, once told. */
      readonly until?: number
    }
  /** This device was not let in: why, for a person, and Ask Again. `over`: its kept copy of the
   *  account's devices no longer agrees with the account's, and asking again starts that copy
   *  over first. `retryAt`: the account takes a new request only from then (epoch ms). */
  | {
      readonly at: 'refused'
      readonly why: string
      readonly over?: true
      readonly retryAt?: number
    }
  /** A step did not go: why, for a person; Try Again and Sign Out are both open. `resumes`: out
   *  of reach, it goes again by itself as the page is woken (`wake`). */
  | { readonly at: 'stopped'; readonly why: string; readonly resumes?: true }
  /** In: the machines are the page's. */
  | { readonly at: 'open' }

/** What the gate opens onto. */
export interface Opened {
  readonly session: SignedIn
  /** The account's computers, on their link or away, as the relay listed them then. */
  readonly computers: readonly Computer[]
}

export interface GateDeps {
  /** The way in to the account: a page that holds its own tokens, or its session service's. */
  readonly account: AccountWay
  /** The page's address now. */
  readonly href: () => string
  /** Leaves the page for `address` (the issuer, or the session service's sign-in). */
  readonly go: (address: string) => void
  readonly enroll: (ask: {
    readonly reach: Reach
    readonly scope: Scope
    /** The request goes out now: the log does not hold this device. */
    readonly asking: () => void
    readonly show: (code: number) => void
    /** The moment (epoch ms) the request is good until, each time it is told. */
    readonly until: (at: number) => void
    /** Ended `limited`: the moment (epoch ms) a request is taken again. */
    readonly retryAt: (at: number) => void
    /** The person gave up (signed out): the request is cancelled. */
    readonly signal: AbortSignal
  }) => Promise<Enrolled>
  /** Whether an enrolment's failure is this device's kept log disagreeing with the account's
   *  (a conflict kept until a person settles it), and how that copy is started over. None: every
   *  failure is the relay out of reach. */
  readonly kept?: {
    readonly conflicts: (error: unknown) => boolean
    readonly startOver: (scope: Scope) => Promise<void>
  }
  /** Whether the account service answers, asked before the page leaves for it, so a sign-in that
   *  could not go stops here in words rather than on a browser's error page; none, not asked. */
  readonly probe?: () => Promise<boolean>
  /**
   * A sign-in with nothing shown, for a tab that holds no session in a browser that has signed in
   * before (`may`): the issuer answers at once, a code while the browser is signed in to the
   * account, so a new tab or window is in without a press. Tried once a tab (`tried`); `known`
   * keeps whether this browser signed in (set once it is signed in, cleared by Sign Out, so a person
   * who signed out is not signed in again behind their back). None: only a press signs in.
   */
  readonly silent?: {
    readonly may: () => boolean
    readonly tried: () => void
    readonly known: (is: boolean) => void
  }
  /** Calls `again` on the page's events that may bring the account back in reach (the network
   *  back, the page shown again); returns how to stop. None: only Try Again goes again. */
  readonly wake?: (again: () => void) => () => void
}

/** Why a sign-in did not go, by the issuer's error code. */
const REFUSED: Readonly<Record<string, string>> = {
  access_denied: 'Signing in was cancelled.',
  [FORGED]: 'That sign-in was not started on this page. Try again.',
}
const REFUSED_ELSE = 'Signing in did not work. Try again.'
/** The issuer's answers to a sign-in with nothing shown that only mean a press is needed (OpenID
 *  Connect Core 3.1.2.6): the ways in show, with nothing said. */
const NEEDS_A_PRESS: ReadonlySet<string> = new Set([
  'login_required',
  'interaction_required',
  'consent_required',
  'account_selection_required',
])

/** Why this browser was not let in, by how the enrolment ended. */
const NOT_IN: { readonly [R in Exclude<Enrolled, 'joined'>]: string } = {
  denied: 'The device did not let this one in.',
  mismatch: 'The codes did not match. Try again and check the code on both.',
  commitment: "This device's request did not hold together. Try again.",
  timeout: 'No device let this one in in time. Try again.',
  accepted: 'Another device took this request. Try again.',
  limited: 'Too many requests to join in a short time. Ask again once the wait is over.',
  user: 'The request was cancelled.',
  busy: 'Your devices are busy letting another device in. Ask again in a moment.',
  approver_gone:
    'The device that took this request can no longer let this one in. Ask again, and check the code on another device.',
  unavailable:
    'None of your devices can take a request right now. Make sure one is on and signed in, then ask again.',
  trust_conflict:
    'Your account could not add this device to its list. Ask again; if it happens again, check the devices on one of your machines.',
  not_in_log: 'It was approved, but the account does not hold this device yet. Try again.',
  closed: 'The connection closed before a device answered. Ask again.',
}
/** The enrolment could not run at all: the relay did not answer it. */
const NO_RELAY = 'The relay could not be reached to ask. Check the connection, then ask again.'
/** This device's kept copy of the account's devices and the account's own no longer agree. */
const CONFLICT =
  'This device remembers a list of your account’s devices that no longer matches the account. Start over to read the list again and ask to join.'

const UNREACHABLE = 'Your Localix Account can’t be reached right now.'
/** A sign-out that did not reach the account: still signed in. */
const NOT_SIGNED_OUT = 'You are still signed in: signing out did not go through. Try again.'
/** A session the account no longer holds: its refresh refused, or a fresh token refused too. */
const ENDED = 'Your sign-in has ended. Sign in again.'

export class AccountGate {
  private shown: GateView = { at: 'working' }
  private readonly listeners = new Set<(view: GateView) => void>()
  private session: SignedIn | null = null
  private lastOpened: Opened | null = null
  private opening: Promise<void> | null = null
  /** Gives up the request to join under way, if one is. */
  private giveUp: AbortController | null = null
  private opened: (opened: Opened) => void = () => undefined
  private inLog: (opened: Opened) => void = () => undefined
  /** Stops listening for the page's wake; set while stopped out of reach. */
  private asleep: (() => void) | null = null
  private waits: { readonly ready: Promise<Opened>; readonly joined: Promise<Opened> }
  /** Whether this session's waits were answered: signing out then gives the next session new
   *  ones, while waits nobody answered yet are kept for whoever already waits on them. */
  private answered = false

  constructor(private readonly deps: GateDeps) {
    this.waits = this.newWaits()
  }

  /** Signed in and the machines listed: the window is made from this. Signed out and in again,
   *  the new session's, never the first. */
  get ready(): Promise<Opened> {
    return this.waits.ready
  }

  /** This device is in the account's log too, or no computer asks it: what a connection to a
   *  computer that admits by the log waits for, since it talks only to the devices its log holds. */
  get joined(): Promise<Opened> {
    return this.waits.joined
  }

  /** Waits for the next session, answered by `opened` and `inLog`. */
  private newWaits() {
    const ready = new Promise<Opened>((done) => {
      this.opened = (opened) => {
        this.answered = true
        done(opened)
      }
    })
    const joined = new Promise<Opened>((done) => {
      this.inLog = done
    })
    return { ready, joined }
  }

  /** Where the gate stands now. */
  view(): GateView {
    return this.shown
  }

  /** The currently active opened session and computer list, or null when signed out. */
  current(): Opened | null {
    return this.lastOpened
  }

  /** Hears every change of the view; returns how to stop. */
  subscribe(listener: (view: GateView) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Signs in by `way`, or by the issuer's own choice of ways: the page leaves for the issuer.
   *  A page that stays (an app, whose browser is another program) waits for the browser after. */
  async start(way?: Way): Promise<void> {
    this.show({ at: 'working' })
    const { probe } = this.deps
    if (probe && !(await probe().catch(() => false))) return this.outOfReach()
    this.deps.go(await this.deps.account.signIn({ way }))
    this.show({ at: 'working', away: true })
    this.listen()
  }

  /** Tries the way in again from where it stopped; a device whose kept log disagrees with the
   *  account's starts that copy over first. */
  async retry(): Promise<void> {
    const { kept } = this.deps
    if (this.shown.at === 'refused' && this.shown.over === true && kept && this.session)
      await kept.startOver(this.session.scope).catch(() => undefined)
    return this.open()
  }

  /**
   * Signs out of this tab: the request to join under way given up, the session ended where it is
   * held, then the ways in. A sign-out that did not go leaves the session as it was and says so
   * (`stopped`): signed in still, the person tries again.
   */
  async signOut(): Promise<void> {
    const session = this.session
    if (session) {
      const out = await session.signOut().then(
        () => true,
        () => false,
      )
      if (!out) return this.show({ at: 'stopped', why: NOT_SIGNED_OUT })
    } else this.deps.account.forget()
    this.giveUp?.abort()
    this.session = null
    this.deps.silent?.known(false)
    this.signedOut()
  }

  /** The session is over: back to the ways in, `why` said. */
  signedOut(why: string | null = null): void {
    this.session = null
    this.lastOpened = null
    if (this.answered) {
      this.answered = false
      this.waits = this.newWaits()
    }
    this.show({ at: 'sign_in', ways: this.deps.account.ways, refused: why })
  }

  /** The session ended by itself: said so when the issuer ended it (`refused`). */
  sessionEnded(refused: boolean): void {
    this.signedOut(refused ? ENDED : null)
  }

  /** One pass of the way in: open when every step goes, else stopped or signed out. */
  open(): Promise<void> {
    if (this.opening !== null) return this.opening
    const run = this.openOnce().finally(() => {
      if (this.opening === run) this.opening = null
    })
    this.opening = run
    return run
  }

  private async openOnce(): Promise<void> {
    this.show({ at: 'working' })
    const session = await this.signedIn()
    if (session === null) return
    // Signed in: this browser is known from here, whether or not a machine has let it in yet.
    this.deps.silent?.known(true)
    const computers = await session.computers().catch(() => null)
    if (computers === 'ended') return this.signedOut(ENDED)
    if (computers === null) return this.outOfReach()
    // Only a computer on its link that admits by the log can let this device into it; every
    // other one is reached by the account alone, or waits until it is on. With none, nothing
    // holds the window: the page joins the log the next time it opens with one.
    const byLog = computers.filter((computer) => computer.online && admitsByLog(computer))
    const opened = { session, computers }
    if (byLog.length === 0) return this.opens(opened)
    // The window is the person's from here; joining the account goes on behind it. Nothing is
    // asked of them until the log is read and a request really goes out.
    this.lastOpened = opened
    this.opened(opened)
    this.show({ at: 'checking' })
    const ended = await this.joins(
      session,
      byLog.map((computer) => computer.name),
    )
    if (ended === 'joined') this.opens(opened)
    // The session ended meanwhile (an ask answered that it is gone): the ways in show already.
    else if (ended !== null && this.session === session) this.show(ended)
  }

  /** This device asks to join the account's log, its view told as the request goes: joined, or
   *  why not; null when the person gave up by signing out. */
  private async joins(
    session: SignedIn,
    on: readonly string[],
  ): Promise<'joined' | GateView | null> {
    const giveUp = new AbortController()
    this.giveUp = giveUp
    let asked: { code: number | null; until?: number } = { code: null }
    let retryAt: number | undefined
    const asking = () => this.show({ at: 'enrol', on, ...asked })
    try {
      const joined = await this.deps.enroll({
        reach: session.reach(),
        scope: session.scope,
        asking,
        show: (code) => ((asked = { ...asked, code }), asking()),
        until: (until) => {
          asked = { ...asked, until }
          if (this.shown.at === 'enrol') asking()
        },
        retryAt: (at) => (retryAt = at),
        signal: giveUp.signal,
      })
      if (giveUp.signal.aborted) return null
      if (joined === 'joined') return joined
      const wait = joined === 'limited' && retryAt !== undefined ? { retryAt } : {}
      return { at: 'refused', why: NOT_IN[joined], ...wait }
    } catch (error) {
      return this.deps.kept?.conflicts(error)
        ? { at: 'refused', why: CONFLICT, over: true }
        : { at: 'refused', why: NO_RELAY }
    } finally {
      if (this.giveUp === giveUp) this.giveUp = null
    }
  }

  /** Stopped out of reach: Try Again, or the page's next wake, goes again. */
  private outOfReach(): void {
    const { wake } = this.deps
    this.show(
      wake
        ? { at: 'stopped', why: UNREACHABLE, resumes: true }
        : { at: 'stopped', why: UNREACHABLE },
    )
    this.listen()
  }

  /** Listens once for the page's wake (the network back, the page shown again), while a step
   *  waits on it (`woken`). */
  private listen(): void {
    const { wake } = this.deps
    if (wake && this.asleep === null) this.asleep = wake(() => this.woken())
  }

  /** Woken: stopped out of reach, the way in is tried again; back from the browser with no
   *  answer, the ways in show again by themselves, with nothing to cancel. An answer that still
   *  comes back (`returns`) signs in as ever. */
  private woken(): void {
    const shown = this.shown
    if (shown.at === 'stopped') void this.open()
    else if (shown.at === 'working' && shown.away === true)
      this.show({ at: 'sign_in', ways: this.deps.account.ways, refused: null })
  }

  private opens(opened: Opened): void {
    this.lastOpened = opened
    this.show({ at: 'open' })
    this.opened(opened)
    this.inLog(opened)
  }

  /** The session this tab has, brings back, or kept; else the ways in are shown. */
  private async signedIn(): Promise<SignedIn | null> {
    if (this.session) return this.session
    const ways = this.deps.account.ways
    try {
      this.session = await this.deps.account.returned(this.deps.href())
    } catch (error) {
      if (!(error instanceof SignInError)) {
        this.outOfReach()
        return null
      }
      const quiet = NEEDS_A_PRESS.has(error.reason)
      const refused = quiet ? null : (REFUSED[error.reason] ?? REFUSED_ELSE)
      this.show({ at: 'sign_in', ways, refused })
      return null
    }
    if (this.session !== null) return this.session
    if (await this.signsInQuietly()) return null
    this.show({ at: 'sign_in', ways, refused: null })
    return null
  }

  /** Leaves for the issuer with nothing to show, where this browser may (`silent`) and the
   *  account service answers; false when it stays, the ways in to be shown. */
  private async signsInQuietly(): Promise<boolean> {
    const { silent, probe } = this.deps
    if (!silent?.may()) return false
    silent.tried()
    if (probe && !(await probe().catch(() => false))) return false
    this.deps.go(await this.deps.account.signIn({ quiet: true }))
    return true
  }

  private show(view: GateView): void {
    // Only a step that waits on the page's wake keeps listening for it: stopped out of reach,
    // and gone to the browser.
    const waits =
      (view.at === 'stopped' && view.resumes !== undefined) ||
      (view.at === 'working' && view.away === true)
    if (!waits) {
      this.asleep?.()
      this.asleep = null
    }
    this.shown = view
    for (const listener of this.listeners) listener(view)
  }
}
