/**
 * What a menu hands a command, parsed at the edge (S18): menus pass the editor's objects (a
 * terminal, a source control, URIs) or our own arguments back, all typed `unknown` here.
 */
import type { Lines } from '@localix-code/contracts'
import { array, fields, number, string } from '@localix-code/contracts'

import type { TestFailure } from './request-parts.ts'

const lines = fields({ start: number, end: number })
const messages = array(string)

/** A terminal's name, when the argument is a terminal. */
export function terminalName(arg: unknown): string | null {
  if (typeof arg !== 'object' || arg === null) return null
  if (!('name' in arg) || !('sendText' in arg)) return null
  return typeof arg.name === 'string' ? arg.name : null
}

/** A source control's root folder path, when the argument is one with a `rootUri`. */
export function scmRoot(arg: unknown): string | null {
  if (typeof arg !== 'object' || arg === null || !('rootUri' in arg)) return null
  const root = arg.rootUri
  if (typeof root !== 'object' || root === null || !('fsPath' in root)) return null
  return typeof root.fsPath === 'string' ? root.fsPath : null
}

/** The `[path, lines, messages?]` our code actions pass. */
export function actionArgs(
  args: readonly unknown[],
): { readonly path: string; readonly lines: Lines; readonly messages: readonly string[] } | null {
  const path = string(args[0])
  const span = lines(args[1])
  if (path === null || span === null || span.start < 1 || span.end < span.start) return null
  return { path, lines: span, messages: messages(args[2]) ?? [] }
}

const position = fields({ line: number })
const range = fields({ start: position, end: position })

function textOf(message: unknown): string | null {
  if (typeof message === 'string') return message
  if (typeof message !== 'object' || message === null || !('value' in message)) return null
  return typeof message.value === 'string' ? message.value : null
}

function fsPathOf(uri: unknown): string | null {
  if (typeof uri !== 'object' || uri === null || !('fsPath' in uri)) return null
  return typeof uri.fsPath === 'string' ? uri.fsPath : null
}

/** The test's label, and its file and lines when it has a place (VS Code's ranges are 0-based). */
function placeOf(test: object): Omit<TestFailure, 'message'> | null {
  const name = 'label' in test ? string(test.label) : null
  if (name === null) return null
  const path = 'uri' in test ? fsPathOf(test.uri) : null
  const span = path !== null && 'range' in test ? range(test.range) : null
  const at = span === null ? null : { start: span.start.line + 1, end: span.end.line + 1 }
  return { name, path, lines: at }
}

/**
 * What the Test Explorer hands a command on a failed test's message: the test (its label, file
 * and range) and the message (a string or Markdown). Null when it is not that.
 */
export function testFailureArgs(arg: unknown): TestFailure | null {
  if (typeof arg !== 'object' || arg === null || !('test' in arg) || !('message' in arg)) {
    return null
  }
  const { test, message } = arg
  const place = typeof test === 'object' && test !== null ? placeOf(test) : null
  const said = typeof message === 'object' && message !== null && 'message' in message
  const text = said ? textOf(message.message) : null
  return place === null || text === null ? null : { ...place, message: text }
}
