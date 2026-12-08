/**
 * The worker's side of the machine's browser (`serve.ts`): it starts localixd by native
 * messaging as the worker starts, serves, and starts again when localixd ends (an update, a
 * restart), waiting longer after each try that failed, up to five minutes. An open native port is
 * also what keeps the worker alive while Chrome runs. A localixd that is missing, not allowed or
 * too old is tried again the same way (an update replaces the program for a moment); Chrome ends
 * an idle worker after half a minute, and starts it again, and this with it, on the next click.
 * The panel's setup screen is where the person is told.
 */
import { connect } from '@localix-ai/localixd-sdk'
import { consoleLog } from '@localix-code/runtime'

import pkg from '../../package.json' with { type: 'json' }
import { browserHands } from '../hands/index.ts'
import { HOST, openNative } from '../native/port.ts'
import { agentTools } from '../panel/agent-tools.ts'
import { serveMachine } from './serve.ts'

const FIRST_WAIT = 2_000
const LONGEST_WAIT = 5 * 60_000

/** Serves the machine's browser for as long as the worker lives. */
export function serveWhileRunning(): void {
  // The window tool in tabs of its own: no chat sits beside any tab here.
  const hands = browserHands({ panelTab: null, log: (text) => consoleLog.info(text) })
  const box = agentTools(hands, undefined, false).tools
  const serverId = `chrome-machine-${crypto.randomUUID()}`
  let wait = FIRST_WAIT
  const again = (): void => {
    setTimeout(start, wait)
    wait = Math.min(wait * 2, LONGEST_WAIT)
  }
  const start = (): void => {
    openNative({
      connect: () => chrome.runtime.connectNative(HOST),
      lastError: () => chrome.runtime.lastError?.message,
    })
      .then(({ transport }) =>
        serveMachine({
          transport,
          connect,
          tools: box,
          serverId,
          version: pkg.version,
          log: (text) => consoleLog.info(text),
        }),
      )
      .then(
        (served) => {
          if (!served.served) return
          wait = FIRST_WAIT
          served.ended.then(again, again)
        },
        () => again(),
      )
  }
  start()
}
