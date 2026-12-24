/**
 * The connection machine's effects carried out in a page (`core/connection.ts`; localixd
 * `docs/link.md`, "A browser", "Opening: IK"): the page's log checked and the machine's Noise key
 * taken from it, never from the relay's list; the admission's effects (`admit.ts`); `0x01 ||
 * message 1` carrying the page's head and the SDK's `initialize`; the answer finished once and
 * the machine's head held to the log (a page behind catches up; another history is a conflict,
 * kept); then one sealed frame per message each way. A machine that admits every device of its
 * account (`byAccount`, TERM-150) holds no log of its own: its key is the relay's row's, the
 * page opens alone (`payload.ts` `byAccount`) and nothing is held to a log, but for this: where
 * the page's own kept log holds that machine, the row may not say another key. The row is the
 * relay's word alone, and it does not undo what the page has checked. With a local address, this
 * computer's own port is tried first (`local.ts`), the same handshake run there with no ticket or
 * admission; the machine decides when to leave it for the relay. The machine owns the state; this
 * file only does what it says and tells it what came of it.
 */
import type { EndKind } from '@localix-code/contracts'

import type { Connection, ConnectionEffect, ConnectionEvent } from '../core/connection.ts'
import { DISCONNECTED, connectionDue, stepConnection } from '../core/connection.ts'
import type { FailureKind } from '../core/failure.ts'
import type { Route } from '../core/connection.ts'
import type { Crypto } from '../crypto/port.ts'
import { Opener, RECORD_OPTIONS, Sealer } from '../noise/frames.ts'
import { plain, unbase64url, utf8 } from '../protocol/bytes.ts'
import type { Head, Log } from '../trust/log.ts'
import { byAccount, byLog } from '../trust/payload.ts'
import type { Dialled, Heard } from '../channels/dialled.ts'
import { linesOf } from '../channels/dialled.ts'
import type { Ports } from '../channels/ports.ts'
import { holdsKeys } from '../trust/state.ts'
import { AdmissionCarrier } from './admit.ts'
import { failureOf } from './failures.ts'
import { Inbox } from './inbox.ts'
import { KEY_MISMATCH, notHere, openLocal, worthTrying } from './local.ts'
import { keptAgainst, syncLog } from './log-sync.ts'
import { openIk } from './open-ik.ts'
import type { Frames, Reach } from './relay.ts'
import type { DeviceKeys, Scope } from './store.ts'
import { deviceKeys, markConflict } from './store.ts'

/** Which machine a page reaches, through which relay, as which account's device. */
export interface Target {
  readonly reach: Reach
  readonly scope: Scope
  /** The machine's device id in the account's log. */
  readonly machine: string
  /** This computer's own port to try before the relay (`LOCAL_ADDRESS`), or none. */
  readonly local: string | null
  /** The machine admits every device of its account (TERM-150): its Noise key (base64url) as
   *  the relay's list of computers gives it; none: it admits by the log. A key that is not the
   *  one the page's kept log holds for the machine is refused. */
  readonly byAccount?: { readonly noise: string }
  /** Told how many bytes of what was sent still wait to go, as each message joins them and each
   *  record leaves: a long message's progress, since the machine grants room as it takes it. */
  readonly leaving?: (left: number) => void
  /** The machine's ports this connection carries (`channels/ports.ts`): given the connection once
   *  it stands, and ended with it. */
  readonly ports?: Ports
}

/** How a connection through the relay ended, as its transport says it: the reason the SDK's
 *  `end` carries, which a host reads into the core's `exited` (`EndKind`, `contracts`). */
interface RelayEnd {
  readonly kind: EndKind
  readonly detail: string
  readonly retryAfter: number | null
}

/** Where what arrives goes, and the end, said once with its kind. */
export interface Delivery {
  readonly message: (text: string) => void
  readonly end: (reason: RelayEnd) => void
}

/** One attempt's resources: nothing of an earlier attempt is reached from a later one. */
interface Held {
  keys?: DeviceKeys
  log?: Log
  carrier?: AdmissionCarrier
  local?: Frames
  machineHead?: Head
  ciphers?: { sealer: Sealer; opener: Opener }
  /** The page's `acp` channel (localixd `docs/channels.md`). */
  dialled?: Dialled
}

export class BrowserConnection {
  private state: Connection = DISCONNECTED
  private readonly inbox = new Inbox<ConnectionEvent>()
  private held: Held = {}
  private activeAttempt = 0
  private initText = ''
  private readonly waiting: string[] = []
  private sending: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly crypto: Crypto,
    private readonly target: Target,
    private readonly delivery: Delivery,
  ) {}

  /** Opens attempt `attempt` with the SDK's `initialize` as message 1's. */
  start(attempt: number, initialize: string): void {
    this.activeAttempt = attempt
    this.initText = initialize
    this.inbox.tell({ kind: 'connect', attempt, machine: this.target.machine })
    void this.run()
  }

  /** A later message: sealed at once when connected, else after the ones before it. */
  send(text: string): void {
    this.waiting.push(text)
    if (this.state.stage === 'connected') this.flush()
  }

  close(): void {
    this.inbox.tell({ kind: 'close', attempt: this.state.attempt || this.activeAttempt })
  }

  private async run(): Promise<void> {
    for (;;) {
      const event = (await this.inbox.next(connectionDue(this.state))) ?? { kind: 'due' }
      const next = stepConnection(this.state, event, performance.now())
      this.state = next.connection
      for (const effect of next.effects) this.carry(effect)
      const { stage } = this.state
      if ((stage === 'disconnected' || stage === 'blocked') && this.state.endSaid) return
    }
  }

  private tell(event: ConnectionEvent): void {
    this.inbox.tell(event)
  }

  private carry(effect: ConnectionEffect): void {
    const { attempt } = effect
    const effects: {
      readonly [K in ConnectionEffect['kind']]: (e: Extract<ConnectionEffect, { kind: K }>) => void
    } = {
      check_trust: () => void this.checkTrust(attempt),
      admission: (e) => this.held.carrier?.carry(e.effect),
      open_local: () => this.openLocal(attempt),
      close_local: () => this.held.local?.socket.close(1000),
      begin_ik: () => void this.handshake(attempt),
      check_peer: () => void this.checkPeer(attempt),
      deliver: () => this.deliver(attempt),
      close_socket: () => {
        this.held.carrier?.frames?.socket.close(1000)
        this.held.local?.socket.close(1000)
      },
      end: (e) => {
        this.target.ports?.drop()
        this.delivery.end({
          kind: e.why,
          detail: this.state.failure?.detail ?? '',
          retryAfter: this.state.failure?.retryAfter ?? null,
        })
      },
    }
    ;(effects[effect.kind] as (e: ConnectionEffect) => void)(effect)
  }

  private async checkTrust(attempt: number): Promise<void> {
    const refuse = (failure: { kind: FailureKind; detail: string }) =>
      this.tell({ kind: 'trust_checked', attempt, failure, local: false })
    try {
      const keys = await deviceKeys(this.crypto, this.target.scope)
      const { byAccount: by, scope, machine } = this.target
      // By the account, the key is the relay's word: only the page's own kept log speaks against it.
      if (by && (await keptAgainst(this.crypto, scope, machine, by.noise)))
        return refuse({
          kind: 'trust',
          detail: 'the checked log holds another key for the machine',
        })
      const log = by ? null : await syncLog(this.crypto, this.target.reach, this.target.scope)
      const known = log === null || (log.state?.devices.has(this.target.machine) ?? false)
      const ask = {
        path: `/v1/connect/${this.target.machine}`,
        purpose: { purpose: 'connect', device: this.target.machine } as const,
        key: keys.signing,
      }
      const carrier = new AdmissionCarrier(this.crypto, this.target.reach, ask, (event) =>
        this.tell({ kind: 'admission', attempt, event }),
      )
      this.held = { keys, carrier, ...(log === null ? {} : { log }) }
      this.tell({
        kind: 'trust_checked',
        attempt,
        failure: known ? null : { kind: 'trust', detail: 'the checked log holds no such machine' },
        local: this.target.local !== null && worthTrying(this.target.machine),
      })
    } catch (error) {
      refuse(failureOf(error))
    }
  }

  /** This computer's own port opened for the attempt; the machine is told how it went. */
  private openLocal(attempt: number): void {
    const address = this.target.local
    if (address === null) return this.tell({ kind: 'local_failed', attempt })
    const local = openLocal(address, {
      opened: () => this.tell({ kind: 'local_opened', attempt }),
      failed: () => this.tell({ kind: 'local_failed', attempt }),
    })
    if (local) this.held = { ...this.held, local }
  }

  /** The socket the attempt runs on now. */
  private frames(route: Route): Frames | undefined {
    return route === 'local' ? this.held.local : (this.held.carrier?.frames ?? undefined)
  }

  /** The machine's key and how the page opens to it: by the log, with its head; by the account,
   *  alone, to the key the relay listed. Null when the attempt holds neither. */
  private opening() {
    const { log } = this.held
    const by = this.target.byAccount
    const noise = by ? unbase64url(by.noise) : null
    if (by) return noise?.length === 32 ? { noise, ...byAccount } : null
    const machine = log?.state?.devices.get(this.target.machine)
    if (!log || !machine) return null
    return { noise: machine.record.noise, ...byLog(log.head) }
  }

  private superseded(attempt: number, route: Route): boolean {
    return (
      this.state.attempt !== attempt ||
      this.state.route !== route ||
      this.state.stage !== 'handshaking'
    )
  }

  private async handshake(attempt: number): Promise<void> {
    const { route } = this.state
    const { keys } = this.held
    const frames = this.frames(route)
    // Kept apart from `waiting`: a handshake left for the relay sends it again there.
    const open = keys && frames ? this.opening() : null
    if (!keys || !frames || !open)
      return this.tell({ kind: 'handshake_failed', attempt, detail: 'no attempt held', route })
    try {
      const { dialled, awaiting } = await openIk(this.crypto, {
        frames,
        own: keys.agreement,
        remote: open.noise,
        params: open.params,
        first: this.initText,
      })
      const reply = await frames.next()
      if (reply === null) {
        const code = frames.closed() ?? 0
        if (route === 'local' && code === KEY_MISMATCH) notHere(this.target.machine)
        return this.tell({ kind: 'closed', attempt, code, route })
      }
      if (typeof reply === 'string')
        return this.tell({ kind: 'handshake_failed', attempt, detail: 'a text answer', route })
      const finished = await awaiting.finish(reply)
      const machineHead = open.answer(dialled.answered(finished.payload))
      if (!machineHead)
        return this.tell({
          kind: 'handshake_failed',
          attempt,
          detail: 'the answer carries no head',
          route,
        })
      // Drop a late answer whose route or attempt was already superseded (e.g. local → relay).
      if (this.superseded(attempt, route)) return
      this.held = {
        ...this.held,
        machineHead,
        ciphers: {
          sealer: new Sealer(this.crypto, finished.send, RECORD_OPTIONS),
          opener: new Opener(this.crypto, finished.receive, RECORD_OPTIONS),
        },
        dialled,
      }
      this.tell({ kind: 'answered', attempt, route })
    } catch (error) {
      this.tell({ kind: 'handshake_failed', attempt, detail: String(error), route })
    }
  }

  /** The machine's answer held to the log read again now, after the handshake: the page and
   *  the machine both still in it with the keys the handshake used, and the machine's head not
   *  another history at a place both hold (a conflict, kept). A removal that came while the
   *  answer was on its way stops the attempt here, before anything is delivered. */
  private async checkPeer(attempt: number): Promise<void> {
    const { keys, machineHead } = this.held
    const refuse = (kind: FailureKind, detail: string) =>
      this.tell({ kind: 'peer_checked', attempt, failure: { kind, detail } })
    if (!keys || !machineHead) return refuse('protocol', 'no answer held')
    // By the account no log vouches for either end: the relay admitted both tokens of the
    // account, and the handshake sealed the stream to the key it listed.
    if (this.target.byAccount) return this.tell({ kind: 'peer_checked', attempt, failure: null })
    try {
      const ours = await syncLog(this.crypto, this.target.reach, this.target.scope)
      if (ours.standing(machineHead) === 'split') {
        await markConflict(this.target.scope, 'split')
        return refuse('trust', 'split')
      }
      const state = ours.state
      if (!state || !holdsKeys(state, keys.signing.public, keys.agreement.public))
        return refuse('trust', 'this page is no longer in the log')
      const machine = state.devices.get(this.target.machine)
      const used = this.held.log?.state?.devices.get(this.target.machine)
      if (!machine || !used || !holdsKeys(state, machine.record.sign, used.record.noise))
        return refuse('trust', 'the machine is no longer in the log')
      this.tell({ kind: 'peer_checked', attempt, failure: null })
    } catch (error) {
      this.tell({ kind: 'peer_checked', attempt, failure: failureOf(error) })
    }
  }

  private deliver(attempt: number): void {
    if (this.held.dialled) this.target.ports?.attach(this.held.dialled, () => this.flush())
    this.flush()
    void this.pump(attempt)
  }

  private flush(): void {
    const { ciphers, dialled } = this.held
    const frames = this.frames(this.state.route)
    if (!ciphers || !dialled || !frames) return
    const { attempt, route } = this.state
    for (const text of this.waiting.splice(0)) {
      this.sending = this.sending.then(async () => {
        await dialled.send(utf8(text))
        this.target.leaving?.(dialled.left())
      })
    }
    this.sending = this.sending
      .then(async () => {
        for (let record = dialled.nextRecord(); record !== null; record = dialled.nextRecord()) {
          frames.socket.send(plain(await ciphers.sealer.seal(record)))
          this.target.leaving?.(dialled.left())
          this.target.ports?.sent()
        }
      })
      .catch(() => {
        frames.socket.close(4400, 'e2e_failed')
        this.tell({ kind: 'closed', attempt, code: 4400, route })
      })
  }

  private async pump(attempt: number): Promise<void> {
    const { route } = this.state
    const { ciphers, dialled } = this.held
    const frames = this.frames(route)
    if (!ciphers || !dialled || !frames) return
    for (let frame = await frames.next(); frame !== null; frame = await frames.next()) {
      let messages: string[]
      let heard: Heard[]
      try {
        if (typeof frame === 'string') throw new Error('a text frame on a stream')
        heard = await dialled.receive(await ciphers.opener.open(frame))
        messages = linesOf(heard)
      } catch {
        // A frame that does not open, or a record the channels refuse, ends the stream.
        frames.socket.close(4400, 'e2e_failed')
        return this.tell({ kind: 'closed', attempt, code: 4400, route })
      }
      for (const one of heard) this.target.ports?.hear(one)
      // Credit the channel gave back goes out with whatever waits.
      this.flush()
      for (const message of messages) this.delivery.message(message)
    }
    this.tell({ kind: 'closed', attempt, code: frames.closed() ?? 0, route })
  }
}
