/**
 * The device machine's effects carried out in a page (`core/device.ts`; TERM-118 E5.1): its keys
 * loaded or made, its log checked and read for what the page is in it, its enrolment run, and
 * every stream of an account it no longer may use ended. The machine owns the state; a result of
 * an account given up comes back with its generation and changes nothing.
 */
import type { Checked, Device, DeviceEffect, DeviceEvent, Enrolled } from '../core/device.ts'
import { START, stepDevice } from '../core/device.ts'
import type { Crypto } from '../crypto/port.ts'
import { keyId } from '../trust/entry.ts'
import { statusKind } from '../core/failure.ts'
import { Conflict } from '../trust/log.ts'
import { holdsKeys } from '../trust/state.ts'
import { BadPage } from '../trust/sync.ts'
import { StorageError } from './idb.ts'
import { enroll } from './enroll.ts'
import { syncLog } from './log-sync.ts'
import type { Reach } from './relay.ts'
import { RelayError } from './relay.ts'
import type { Scope } from './store.ts'
import { deviceKeys } from './store.ts'

/** The account a generation is for, and what the page shows and is told. */
export interface Account {
  readonly reach: Reach
  readonly scope: Scope
  readonly name: string
}

export interface DeviceHooks {
  /** The code of an enrolment, to show the person. */
  readonly show: (code: number) => void
  /** Every stream of `generation`'s account must end now. */
  readonly stopStreams: (generation: number) => void
  /** The device stands somewhere new. */
  readonly changed: (device: Device) => void
}

async function check(crypto: Crypto, account: Account): Promise<Checked> {
  try {
    const keys = await deviceKeys(crypto, account.scope)
    const log = await syncLog(crypto, account.reach, account.scope)
    if (!log.state) return { as: 'empty' }
    if (holdsKeys(log.state, keys.signing.public, keys.agreement.public)) return { as: 'member' }
    const id = await keyId(crypto, keys.signing.public)
    return { as: 'not_member', wasMember: log.state.removed.has(id) }
  } catch (error) {
    if (error instanceof StorageError) return { as: 'storage' }
    if (error instanceof Conflict)
      return error.refused ? { as: 'invalid' } : { as: 'conflict', reason: error.kind }
    if (error instanceof BadPage) return { as: 'invalid' }
    const kind = error instanceof RelayError ? statusKind(error.status) : 'transient'
    return kind === 'protocol' ? { as: 'invalid' } : { as: 'unreachable', kind }
  }
}

export class BrowserDevice {
  private state: Device = START
  private readonly accounts = new Map<number, Account>()

  constructor(
    private readonly crypto: Crypto,
    private readonly hooks: DeviceHooks,
  ) {}

  get device(): Device {
    return this.state
  }

  /** The page signs in to `account`: a new generation. */
  signIn(account: Account): void {
    const generation = this.state.generation + 1
    this.accounts.set(generation, account)
    this.tell({ kind: 'account', generation })
  }

  enrol(): void {
    this.tell({ kind: 'enrol', generation: this.state.generation })
  }

  recheck(): void {
    this.tell({ kind: 'recheck', generation: this.state.generation })
  }

  private tell(event: DeviceEvent): void {
    const next = stepDevice(this.state, event)
    const moved = next.device !== this.state
    this.state = next.device
    for (const effect of next.effects) this.carry(effect)
    if (moved) this.hooks.changed(this.state)
  }

  private carry(effect: DeviceEffect): void {
    const { generation } = effect
    const account = this.accounts.get(generation)
    const effects: { readonly [K in DeviceEffect['kind']]: () => void } = {
      load: () => {
        if (account)
          void deviceKeys(this.crypto, account.scope).then(
            () => this.tell({ kind: 'loaded', generation }),
            () => this.tell({ kind: 'checked', generation, checked: { as: 'storage' } }),
          )
      },
      check: () => {
        if (account)
          void check(this.crypto, account).then((checked) =>
            this.tell({ kind: 'checked', generation, checked }),
          )
      },
      enroll: () => {
        if (!account) return
        const ask = {
          reach: account.reach,
          scope: account.scope,
          name: account.name,
          show: this.hooks.show,
        }
        void enroll(this.crypto, ask).then(
          (ended: Enrolled) => this.tell({ kind: 'enrolled', generation, ended }),
          () => this.tell({ kind: 'enrolled', generation, ended: 'closed' }),
        )
      },
      stop_streams: () => this.hooks.stopStreams(generation),
    }
    effects[effect.kind]()
  }
}
