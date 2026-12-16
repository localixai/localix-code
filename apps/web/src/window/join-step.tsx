/**
 * This device joining the account's log, over the window that opened before it (TERM-122): the
 * host's `GateView` while it joins (`enrol`, and `refused` should it not go) drawn as the
 * product's join dialog (`@localix-code/ui`'s `JoinAsk`); every other place draws nothing. Hide
 * puts the dialog away until there is something new to say: the code coming, or another stop.
 */
import type { JoinStage } from '@localix-code/ui'
import { JoinAsk } from '@localix-code/ui'
import { useState } from 'react'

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
  const [hidden, setHidden] = useState<string | null>(null)
  const stageOf = STAGES[props.view.at] as (
    view: GateView,
    gate: AccountGate,
    on: readonly string[],
  ) => JoinStage | null
  const stage = stageOf(props.view, props.gate, props.on)
  if (stage === null) return null
  const key = keyOf(stage)
  if (key === hidden) return null
  return <JoinAsk stage={stage} self={props.self} hide={() => setHidden(key)} />
}
