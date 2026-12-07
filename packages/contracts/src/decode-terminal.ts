/**
 * What a page says it typed into a terminal (`TerminalKey`), decoded at the edge like every other
 * intent: a key names its place on the keyboard and every modifier, and nothing else passes.
 */
import type { Decoder } from './decode.ts'
import { boolean, fields, literal, orNull, string, tagged } from './decode.ts'
import type { TerminalKey } from './terminal.ts'

const mods = fields({ shift: boolean, ctrl: boolean, alt: boolean, meta: boolean })

export const terminalKey: Decoder<TerminalKey> = tagged<'type', TerminalKey>('type', {
  text: fields({ type: literal('text'), text: string }),
  paste: fields({ type: literal('paste'), text: string }),
  key: fields({ type: literal('key'), code: string, text: orNull(string), mods }),
})
