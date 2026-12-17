/**
 * This device joining the account's log, over the window that opened before it (TERM-122): the
 * host's `GateView` while it joins (`enrol`, and `refused` should it not go) drawn as the
 * product's join dialog (`@localix-code/ui`'s `JoinAsk`); every other place draws nothing. Hide
 * puts the dialog away until there is something new to say (the code coming, another stop), or
 * until the person asks for it again from the window (`showJoin`, the places that wait on a
 * machine that admits by the log offer it, TERM-150): a request is never lost behind Hide.
 */
import type { JoinStage } from '@localix-code/ui'
import { JoinAsk } from '@localix-code/ui'
import { useSyncExternalStore } from 'react'

import type { AccountGate, GateView } from '../host/account-gate.ts'

type Of<A extends GateView['at']> = Extract<GateView, { at: A }>

/** Each place the gate stands, as what the dialog says; null where there is nothing to say. */
const STAGES: {
  readonly [A in GateView['at']]: (
    view: Of<A>,
    gate: AccountGate,
    on: readonly string[],
  ) => JoinStage | null
} = {
  sign_in: () => null,
  working: () => null,
  checking: () => null,
  enrol: (view) => ({
    kind: 'asking',
    code: view.code,
    on: view.on,
    ...(view.until === undefined ? {} : { until: view.until }),
  }),
  refused: (view, gate, on) => ({
    kind: 'stopped',
    why: view.why,
    on,
    again: () => void gate.retry(),
    ...(view.over === true ? { over: true as const } : {}),
    ...(view.retryAt === undefined ? {} : { retryAt: view.retryAt }),
  }),
  // Out of reach with the window open: the account's own line says so; nothing is asked here.
  stopped: () => null,
  open: () => null,
}

/** The stage the person hid, by its key; one for the page, so the window can bring it back. */
let hiddenKey: string | null = null
const heard = new Set<() => void>()
const hide = (key: string | null) => {
  hiddenKey = key
  for (const listener of heard) listener()
}
const subscribe = (listener: () => void) => {
  heard.add(listener)
  return () => {
    heard.delete(listener)
  }
}

/** Brings the hidden request back on screen. */
export const showJoin = (): void => hide(null)

/** What makes a stage new to the person: its kind with its code or its reason; the moment a
 *  code holds until, told again, is not news. */
const keyOf = (stage: JoinStage): string =>
  JSON.stringify({ ...stage, again: null, on: null, until: null })

export function JoinStep(props: {
  readonly view: GateView
  readonly gate: AccountGate
  /** The account's machines by name, where this device is let in. */
  readonly on: readonly string[]
  /** What this device is, in words: `this browser`, `this phone`. */
  readonly self: string
}) {
  const hidden = useSyncExternalStore(subscribe, () => hiddenKey)
  const stageOf = STAGES[props.view.at] as (
    view: GateView,
    gate: AccountGate,
    on: readonly string[],
  ) => JoinStage | null
  const stage = stageOf(props.view, props.gate, props.on)
  if (stage === null) return null
  const key = keyOf(stage)
  if (key === hidden) return null
  return <JoinAsk stage={stage} self={props.self} hide={() => hide(key)} />
}
