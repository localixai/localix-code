/**
 * The core's effects carried out through one table typed over the `Effect` union (S5,
 * LS-TYPE-3): a kind without its handler does not compile, and no code compares a kind to a
 * string. The host composes the table; this file only calls into it.
 */
import type { Effect } from '@localix-code/core'

export type EffectHandlers = {
  readonly [K in Effect['kind']]: (effect: Extract<Effect, { readonly kind: K }>) => void
}

/** Calls the handler of the effect's kind; the one assertion is the table's own proof. */
export function runEffect(handlers: EffectHandlers, effect: Effect): void {
  const handle = handlers[effect.kind] as (effect: Effect) => void
  handle(effect)
}
