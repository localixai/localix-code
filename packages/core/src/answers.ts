/**
 * How the core takes localixd's answer to each call it sent, by the call's tag: what to do with
 * the result, and with a refusal. The table is `incoming.ts`'s; a module that owns some tags
 * gives its part of it typed here.
 */
import type { CallError } from './link.ts'
import type { Tag } from './state.ts'
import type { Tx } from './tx.ts'

export type Answers = {
  readonly [K in Tag['kind']]: {
    readonly ok: (tx: Tx, tag: Extract<Tag, { kind: K }>, result: unknown) => void
    readonly fail: (tx: Tx, tag: Extract<Tag, { kind: K }>, error: CallError) => void
  }
}
