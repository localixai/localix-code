/**
 * `OnceConnect` on the daemon: `localixd acp` started for the one turn (the binary the extension
 * uses, found the same way, with the person's login-shell environment) and the SDK's connection
 * over its stdio. Closing the connection ends that process.
 */
import type { ClientHandlers } from '@localix-ai/localixd-sdk'
import { connect } from '@localix-ai/localixd-sdk'
import { stdioTransport } from '@localix-ai/localixd-sdk/node'
import type { Log } from '@localix-code/runtime'

import type { Found } from '../daemon/find-binary.ts'
import { childEnv } from '../daemon/shell-path.ts'
import type { OnceConnect } from './ask-once.ts'

interface Untyped {
  request(method: string, params: unknown): Promise<unknown>
}

export interface DaemonOnceDeps {
  readonly locate: () => Promise<Found>
  readonly client: { readonly name: string; readonly version: string }
  readonly log: Log
}

const KILL_AFTER_MS = 3000

export function daemonOnce(deps: DaemonOnceDeps): OnceConnect {
  return async (options) => {
    const found = await deps.locate()
    if (!found.found) throw new Error('localixd is not installed')
    const transport = stdioTransport({
      command: found.path,
      args: ['acp'],
      env: await childEnv(),
      windowsHide: true,
      stderr: (text) => deps.log.debug(`[localixd, commit message] ${text.trimEnd()}`),
    })
    try {
      const conn = await connect({
        transport,
        client: deps.client,
        handlers: options.handlers as unknown as ClientHandlers,
        notifications: options.notifications,
      })
      const acp = conn.acp as unknown as Untyped
      return {
        request: (method, params) => acp.request(method, params),
        ended: conn.ended,
        close: () => {
          conn.close()
          transport.close({ killAfterMs: KILL_AFTER_MS })
        },
      }
    } catch (error) {
      transport.close({ killAfterMs: KILL_AFTER_MS })
      throw error
    }
  }
}
