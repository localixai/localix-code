/**
 * The machine as the machines screen shows it: what it says of its system to any device, asked
 * once it is ready (`_ai.localix/machine/info`); and its devices, read while a screen shows them
 * and again after one is revoked (`_ai.localix/devices/list`, `devices/revoke`). localixd says
 * nothing when a device pairs or goes, so the list is read when it is looked at, never on a timer.
 */
import type { DeviceRow, SystemView } from '@localix-code/contracts'

import type { Answers } from './answers.ts'
import { refused } from './errors.ts'
import { call, emit } from './tx.ts'
import type { Tx } from './tx.ts'
import type { Obj } from './wire.ts'
import { list, num, obj, str } from './wire.ts'

/** What the machine said of its system; null for an answer that is not one. */
function systemOf(payload: unknown): SystemView | null {
  const info = obj(payload)
  const os = str(info, 'os')
  if (os === null) return null
  return {
    name: str(info, 'name') ?? '',
    hostname: str(info, 'hostname') ?? '',
    os,
    osName: str(info, 'osName'),
    arch: str(info, 'arch') ?? '',
    cpus: num(info, 'cpus') ?? 0,
    memory: num(info, 'memory') ?? 0,
    home: str(info, 'home'),
  }
}

/** One row of the list; null for one with no id. */
function deviceOf(row: Obj): DeviceRow | null {
  const id = str(row, 'id')
  if (id === null) return null
  return {
    id,
    name: str(row, 'name') ?? id,
    profile: str(row, 'profile') ?? '',
    fingerprint: str(row, 'fingerprint'),
    created: str(row, 'created'),
    lastSeen: str(row, 'lastSeen'),
  }
}

export function askSystem(tx: Tx): void {
  call(tx, '_ai.localix/machine/info', {}, { kind: 'system' })
}

export function askDevices(tx: Tx): void {
  call(tx, '_ai.localix/devices/list', {}, { kind: 'devices' })
}

export function onRevokeIntent(tx: Tx, device: string): void {
  call(tx, '_ai.localix/devices/revoke', { device }, { kind: 'revoke' })
}

/** How localixd's answers to these calls are taken: spread into the core's answers. */
export const DEVICE_ANSWERS: Pick<Answers, 'system' | 'devices' | 'revoke'> = {
  system: {
    ok: (tx, _tag, result) => emit(tx, { op: 'system', system: systemOf(result) }),
    fail: (tx, _tag, error) => refused(tx, 'The machine did not say what it is', null, error),
  },
  devices: {
    ok: (tx, _tag, result) => {
      const devices = list(obj(result), 'devices').flatMap((row) => deviceOf(row) ?? [])
      emit(tx, { op: 'devices', devices: { ...tx.state.view.devices, read: true, devices } })
    },
    fail: (tx, _tag, error) => refused(tx, 'The devices could not be read', null, error),
  },
  revoke: {
    // The device is gone: the list is read again, as it is now.
    ok: (tx) => askDevices(tx),
    fail: (tx, _tag, error) => refused(tx, 'The device could not be revoked', null, error),
  },
}
