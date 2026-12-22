/**
 * How a tool is told to an agent: its name, words and input, and what a client may do with it
 * before it is ever called.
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

/**
 * Asks a client that looks tools up as they are needed to have this one from the start: a tool the
 * chat is about, whose first call would else be made without its schema. A client that knows no
 * such word passes it over.
 */
export const UPFRONT = { _meta: { 'anthropic/alwaysLoad': true } } as const
