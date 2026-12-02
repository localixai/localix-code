/**
 * What the chat page's native context menu hands a command, parsed at the edge (S18): VS Code
 * passes the right-clicked element's `data-vscode-context` JSON as the first argument. A file
 * link carries `path` (absolute), `line` and `endLine` (1-based, optional) and `folder`; a
 * message or a code block carries `text`, a code block also `language`.
 */
import type { Lines } from '@localix-code/contracts'

type Json = Readonly<Record<string, unknown>>

function object(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : null
}

function positive(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : null
}

export interface FileTarget {
  readonly path: string
  readonly lines: Lines | null
  readonly folder: boolean
}

export function fileTarget(arg: unknown): FileTarget | null {
  const context = object(arg)
  const path = context?.['path']
  if (context === null || typeof path !== 'string' || path.length === 0) return null
  const line = positive(context['line'])
  const end = positive(context['endLine'])
  return {
    path,
    lines: line === null ? null : { start: line, end: end !== null && end >= line ? end : line },
    folder: context['folder'] === true,
  }
}

export interface TextTarget {
  readonly text: string
  readonly language: string | null
}

export function textTarget(arg: unknown): TextTarget | null {
  const context = object(arg)
  const text = context?.['text']
  if (context === null || typeof text !== 'string') return null
  const language = context['language']
  return { text, language: typeof language === 'string' && language.length > 0 ? language : null }
}
