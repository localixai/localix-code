/**
 * A device asking this machine's owner for what its grant leaves to them
 * (`_ai.localix/access/ask`, put by localixd to the clients that manage its devices: a browser of
 * the account asking for a shell). The ask stands among the machine's devices
 * (`DevicesView.asks`), shown wherever the person is, until they answer it (`devices.answer`:
 * this once, for the asking device's connection, or for good, which localixd keeps in
 * `access.toml`, so the device is not asked again; or no), or until localixd withdraws it
 * (`$/cancel_request`: another device answered, its time ran out, the asking device left), when
 * it goes unanswered: localixd no longer waits.
 */
import type { AccessAskParams, AccessAskResult, RpcId } from '@localix-ai/localixd-sdk'
import type { AccessAnswer, AccessAskView, CoreIntent } from '@localix-code/contracts'

import { without } from './state.ts'
import type { Tx } from './tx.ts'
import { emit, log, reply } from './tx.ts'

const idOf = (rpc: RpcId): string => String(rpc)

/** Each answer in localixd's word: a connection is its `session`. */
const SAID: Readonly<Record<AccessAnswer, AccessAskResult['answer']>> = {
  once: 'once',
  connection: 'session',
  always: 'always',
  deny: 'deny',
}

function setAsks(tx: Tx, asks: readonly AccessAskView[]): void {
  emit(tx, { op: 'devices', devices: { ...tx.state.view.devices, asks } })
}

export function onAccessAsk(tx: Tx, rpc: RpcId, params: AccessAskParams): void {
  const id = idOf(rpc)
  tx.state = { ...tx.state, accessAsks: { ...tx.state.accessAsks, [id]: rpc } }
  const ask: AccessAskView = {
    id,
    device: params.device.name,
    capability: params.capability,
    folder: params.target.folder ?? null,
  }
  setAsks(tx, [...tx.state.view.devices.asks.filter((one) => one.id !== id), ask])
}

/** Takes the ask `id` away: its request's id, or null when it is no longer open. */
function take(tx: Tx, id: string): RpcId | null {
  const rpc = tx.state.accessAsks[id]
  if (rpc === undefined) return null
  tx.state = { ...tx.state, accessAsks: without(tx.state.accessAsks, id) }
  setAsks(
    tx,
    tx.state.view.devices.asks.filter((one) => one.id !== id),
  )
  return rpc
}

export function onAccessAnswer(
  tx: Tx,
  intent: Extract<CoreIntent, { type: 'devices.answer' }>,
): void {
  const rpc = take(tx, intent.ask)
  if (rpc === null) return log(tx, 'info', `the device's ask ${intent.ask} is no longer open`)
  reply(tx, rpc, { answer: SAID[intent.answer] })
}

/** localixd withdrew an ask: whether it was a device's (and is gone now). */
export const onAccessWithdrawn = (tx: Tx, rpc: RpcId): boolean => take(tx, idOf(rpc)) !== null

/** localixd's process ended: its asks went with it. */
export function dropAccessAsks(tx: Tx): void {
  if (Object.keys(tx.state.accessAsks).length === 0) return
  tx.state = { ...tx.state, accessAsks: {} }
  setAsks(tx, [])
}
