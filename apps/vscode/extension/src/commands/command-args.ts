/**
 * What a menu hands a command, parsed at the edge (S18): menus pass the editor's objects (a
 * terminal, a source control, URIs) or our own arguments back, all typed `unknown` here.
 */
import type { Lines } from '@localix-code/contracts'
import { array, fields, number, string } from '@localix-code/contracts'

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
