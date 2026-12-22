/**
 * How a tool is told to an agent: its name, words and input, what a client may do with it before
 * it is ever called, and what a call of it gives back.
 */

/** A tool as `tools/list` names it. */
export interface ToolInfo {
  readonly name: string
  readonly description: string
  readonly inputSchema: object
  /** What a client may rely on: a tool that changes nothing may be called beside others. */
  readonly annotations?: { readonly readOnlyHint: boolean }
  readonly _meta?: Readonly<Record<string, unknown>>
}

/** A picture a tool gives back: base64 with no `data:` prefix, and its type. */
export interface ToolImage {
  readonly data: string
  readonly mimeType: string
}

/** What a tool call gives back: its text, whether the call failed, and any pictures. */
export interface ToolOutput {
  readonly text: string
  readonly isError: boolean
  readonly images?: readonly ToolImage[]
}

/**
 * Asks a client that looks tools up as they are needed to have this one from the start: a tool the
 * chat is about, whose first call would else be made without its schema. A client that knows no
 * such word passes it over.
 */
export const UPFRONT = { _meta: { 'anthropic/alwaysLoad': true } } as const
