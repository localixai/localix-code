/**
 * The person's own Chrome for the app's agents (the window tool's `browser: "chrome"`). The
 * extension serves it through localixd (`_ai.localix/browser/call`, local only); this is the app's
 * side of that door, one seam the window tool routes to. It is offered only while Agent access
 * and Allow Agents to Use Chrome are both on, read at each call: turned off, further calls are
 * refused with the reason and nothing is sent, so the agent's tabs are never closed behind the
 * person's back. Several chats share the app's one connection, which localixd names alone, so
 * each call carries its chat's scope (`CHROME_SCOPE_KEY`) and Chrome keeps each chat's tabs
 * apart. The agent chooses Chrome; a failure never falls back to another browser.
 */
import type { GivenFile } from '@localix-code/contracts'
import { CHROME_SCOPE_MAX, filesMeta, scopeMeta } from '@localix-code/contracts'

import type { Request } from '../daemon-files.ts'
import type { ToolImage, ToolOutput } from '../mcp/protocol.ts'

/** The two settings that decide it, read at each call. */
export interface ChromeAccess {
  /** Settings › Agents › Agent access. */
  readonly agentAccess: boolean
  /** Settings › Agents › Allow Agents to Use Chrome. */
  readonly agentChrome: boolean
}

export interface ChromeParts {
  readonly request: Request
  readonly access: () => ChromeAccess
}

export interface ChromeBrowser {
  /** Whether Chrome is offered to the app's agents now. */
  readonly offered: () => boolean
  /**
   * One tool call of `chat` in Chrome (`name` and `input` as the extension's tool takes them), with
   * the `files` it gives a page; throws the reason when Chrome is not offered or not reachable.
   */
  readonly call: (
    chat: string,
    name: string,
    input: Readonly<Record<string, unknown>>,
    files?: readonly GivenFile[],
  ) => Promise<ToolOutput>
}

const NOT_ALLOWED =
  'The person has not allowed agents to use Chrome (Settings › Agents › Allow Agents to Use Chrome): this chat cannot reach it, and no tab of its is closed.'
const NO_ACCESS =
  'The person turned Agent access off (Settings › Agents): this chat cannot reach Chrome, and no tab of its is closed.'
const NO_BROWSER =
  'Chrome is not connected: open Chrome with Localix Code for Chrome installed, then try again.'

/** localixd's refusal when no connection serves the browser. */
const NO_BROWSER_CODE = -32012

const isFields = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** An MCP result as a tool's output; one that is none is an error for the agent to read. */
function outputOf(result: unknown): ToolOutput {
  if (!isFields(result) || !Array.isArray(result['content'])) {
    return { text: 'Chrome answered with something that is no tool result.', isError: true }
  }
  const text: string[] = []
  const images: ToolImage[] = []
  for (const part of result['content'] as unknown[]) {
    if (!isFields(part)) continue
    if (typeof part['text'] === 'string') text.push(part['text'])
    if (typeof part['data'] === 'string' && typeof part['mimeType'] === 'string') {
      images.push({ data: part['data'], mimeType: part['mimeType'] })
    }
  }
  return {
    text: text.join('\n'),
    isError: result['isError'] === true,
    ...(images.length > 0 ? { images } : {}),
  }
}

export function chromeBrowser(parts: ChromeParts): ChromeBrowser {
  const refusal = (): string | null => {
    const access = parts.access()
    if (!access.agentAccess) return NO_ACCESS
    return access.agentChrome ? null : NOT_ALLOWED
  }
  return {
    offered: () => refusal() === null,
    call: async (chat, name, input, files = []) => {
      const why = refusal()
      if (why !== null) throw new Error(why)
      if (chat === '' || chat.length > CHROME_SCOPE_MAX) {
        throw new Error('this chat has no scope Chrome can keep its tabs under')
      }
      try {
        const result = await parts.request('_ai.localix/browser/call', {
          method: 'tools/call',
          params: { name, arguments: input, _meta: { ...scopeMeta(chat), ...filesMeta(files) } },
        })
        return outputOf(result)
      } catch (error) {
        const code = (error as { readonly code?: unknown } | null)?.code
        if (code === NO_BROWSER_CODE) throw new Error(NO_BROWSER, { cause: error })
        throw error
      }
    },
  }
}
