/**
 * What a page says it typed into a terminal (`TerminalKey`), decoded at the edge like every other
 * intent: a key names its place on the keyboard and every modifier, a wheel its whole rows and the
 * cell it turned over, and nothing else passes.
 */
import type { Decoder } from './decode.ts'
import { array, boolean, fields, literal, number, orNull, string, tagged } from './decode.ts'
import type { TerminalKey } from './terminal.ts'
import type { TerminalFindStep, TerminalIntent } from './terminals.ts'

const mods = fields({ shift: boolean, ctrl: boolean, alt: boolean, meta: boolean })

/** Whole rows a wheel turned, either way, at most a screen's worth of a thousand. */
const whole: Decoder<number> = (input) =>
  Number.isInteger(input) && Math.abs(input as number) <= 1000 ? (input as number) : null

/** A cell's column or row on the screen, from 0. */
const cell: Decoder<number> = (input) =>
  Number.isInteger(input) && (input as number) >= 0 && (input as number) < 1000
    ? (input as number)
    : null

export const terminalKey: Decoder<TerminalKey> = tagged<'type', TerminalKey>('type', {
  text: fields({ type: literal('text'), text: string }),
  paste: fields({ type: literal('paste'), text: string }),
  key: fields({
    type: literal('key'),
    code: string,
    text: orNull(string),
    mods,
    optionMeta: boolean,
  }),
  wheel: fields({ type: literal('wheel'), by: whole, x: cell, y: cell }),
})

/** A terminal's size each way, as the daemon takes it: 1 to 1000 cells. */
export const cells: Decoder<number> = (input) =>
  Number.isInteger(input) && (input as number) >= 1 && (input as number) <= 1000
    ? (input as number)
    : null

/** What a find looks for, as the daemon takes it: 1 to 1024 characters. */
const findText: Decoder<string> = (input) => {
  if (typeof input !== 'string' || input === '') return null
  let chars = 0
  for (const _ of input) chars += 1
  return chars <= 1024 ? input : null
}

const findStep: Decoder<TerminalFindStep> = tagged<'type', TerminalFindStep>('type', {
  query: fields({ type: literal('query'), text: findText, case: boolean }),
  next: fields({ type: literal('next') }),
  previous: fields({ type: literal('previous') }),
  close: fields({ type: literal('close') }),
})

/** The person's terminal intents, by their type: spread into the page's intent decoders. */
export const TERMINAL_INTENTS: {
  readonly [T in TerminalIntent['type']]: Decoder<Extract<TerminalIntent, { type: T }>>
} = {
  'term.list': fields({ type: literal('term.list') }),
  'term.new': fields({
    type: literal('term.new'),
    pane: orNull(string),
    cwd: string,
    cols: cells,
    rows: cells,
  }),
  'term.show': fields({
    type: literal('term.show'),
    pane: orNull(string),
    id: string,
    cols: cells,
    rows: cells,
  }),
  'term.hide': fields({ type: literal('term.hide'), pane: orNull(string) }),
  'term.keys': fields({
    type: literal('term.keys'),
    pane: orNull(string),
    keys: array(terminalKey),
  }),
  'term.size': fields({
    type: literal('term.size'),
    pane: orNull(string),
    cols: cells,
    rows: cells,
  }),
  'term.scroll': fields({ type: literal('term.scroll'), pane: orNull(string), by: orNull(number) }),
  'term.close': fields({ type: literal('term.close'), id: string }),
  'term.find': fields({ type: literal('term.find'), pane: orNull(string), find: findStep }),
  'term.looking': fields({ type: literal('term.looking'), looking: boolean }),
}
