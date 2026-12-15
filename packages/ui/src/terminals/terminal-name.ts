/**
 * What a terminal is called, the same in its row and over its screen. A shell sets its window
 * title to its user, machine and folder, which says nothing a row does not: while the shell
 * itself waits, a terminal is called by the folder it is in now; while a program runs in it, by the title
 * that program set, else by the program.
 */
import type { TerminalEntry } from '@localix-code/contracts'

const SHELLS = new Set(['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'tcsh', 'csh', 'nu', 'pwsh'])

/** A folder's last name. */
export function lastName(path: string): string {
  const parts = path.split('/').filter((part) => part !== '')
  return parts.at(-1) ?? path
}

/** The terminal's name, from its entry in the list and the title its program set. */
export function terminalName(entry: TerminalEntry | null, title: string | null): string {
  const program = entry?.program ?? null
  if (program !== null && !SHELLS.has(program)) return title ?? program
  if (entry !== null) return lastName(entry.folder ?? entry.cwd)
  return title ?? 'Terminal'
}
