/**
 * The editor's MCP server, started with the window and given to every session the core opens:
 * the agent reaches this window's tools (`editor-tools.ts`) at a local address with a token of
 * its own. The setting `localix.editorTools` turns it off; changing it stops or starts the
 * server, and sessions opened afterwards get the new list (open ones keep what they had).
 */
import type { McpServer } from '@localix-ai/localixd-sdk'
import type { HostEvent } from '@localix-code/core'
import * as vscode from 'vscode'

import type { SafeLog } from '../safe-log.ts'
import { editorToolbox } from './editor-tools.ts'
import { serveMcp } from './mcp-http.ts'
import type { McpHttp } from './mcp-http.ts'

const SETTING = 'editorTools'

/** How sessions name the server: the agent sees its tools as this server's. */
const NAME = 'vscode'

const serverOf = (served: McpHttp): McpServer => ({
  type: 'http',
  name: NAME,
  url: served.url,
  headers: [{ name: 'Authorization', value: `Bearer ${served.token}` }],
})

export function startEditorMcp(
  context: vscode.ExtensionContext,
  feed: (event: HostEvent) => void,
  log: SafeLog,
): void {
  let served: McpHttp | null = null
  const apply = async (): Promise<void> => {
    const on = vscode.workspace.getConfiguration('localix').get<boolean>(SETTING, true)
    if (on && served === null) served = await serveMcp(editorToolbox)
    if (!on && served !== null) {
      served.close()
      served = null
    }
    feed({ kind: 'mcp', servers: served === null ? [] : [serverOf(served)] })
  }
  const run = (): void => {
    apply().catch((error: unknown) => {
      log.error(`the editor's tools: ${error instanceof Error ? error.message : String(error)}`)
    })
  }
  run()
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((change) => {
      if (change.affectsConfiguration(`localix.${SETTING}`)) run()
    }),
    { dispose: () => served?.close() },
  )
}
