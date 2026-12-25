/**
 * The worker's side of the machine's browser (`serve.ts`): it starts localixd by native
 * messaging as the worker starts, serves, and starts again when localixd ends (an update, a
 * restart), waiting longer after each try that failed, up to five minutes. An open native port is
 * also what keeps the worker alive while Chrome runs. A localixd that is missing, not allowed or
 * too old is tried again the same way (an update replaces the program for a moment), and at once
 * when a panel says it reached one (`reached.ts`); Chrome ends an idle worker after half a minute,
 * and starts it again, and this with it, on the next click or a panel's word.
 * The panel's setup screen is where the person is told. Each connection keeps its callers'
 * tools apart (`callers.ts`): every program the daemon names has tabs of its own, and a chat that
 * names its scope has its tabs keyed under the window's prefix (`c:w1`), as the app's window
 * names them.
 */
import { connect } from '@localix-ai/localixd-sdk'
import type { GivenFile } from '@localix-code/contracts'
import type { Toolbox } from '@localix-code/runtime'
import { CHROME_TAB_PREFIX, consoleLog } from '@localix-code/runtime'

import pkg from '../../package.json' with { type: 'json' }
import { browserHands } from '../hands/index.ts'
import { HOST, openNative } from '../native/port.ts'
import { agentTools } from '../panel/agent-tools.ts'
import { REACHED } from '../reached.ts'
import type { CallerTools } from './callers.ts'
import { Callers } from './callers.ts'
import { serveMachine } from './serve.ts'

const FIRST_WAIT = 2_000
const LONGEST_WAIT = 5 * 60_000

/** A caller's tools for one call, which may carry the files it gives a page. */
type CallTools = (files: readonly GivenFile[]) => Toolbox

/** A caller's window tool, in tabs of its own: no chat sits beside any tab here. A chat's scope
 *  keys its tabs as the app's window does (`c:w1`); a call with none, `w1`. The files an upload
 *  names come with its call: the extension reads none itself. */
function callerTools(scope: string | null): CallerTools<CallTools> {
  let given: readonly GivenFile[] = []
  const hands = browserHands({
    panelTab: null,
    log: (text) => consoleLog.info(text),
    prefix: scope === null ? '' : CHROME_TAB_PREFIX,
    files: async (paths) =>
      paths.map((path) => {
        const file = given.find((one) => one.path === path)
        if (file === undefined) throw new Error(`\`${path}\` did not come with this call`)
        return file
      }),
  })
  const tools = agentTools(hands, 'own')
  return {
    tools: (files) => {
      if (files.length > 0) given = files
      return tools
    },
    dispose: hands.dispose,
  }
}

/** Serves the machine's browser for as long as the worker lives. */
export function serveWhileRunning(): void {
  const serverId = `chrome-machine-${crypto.randomUUID()}`
  let wait = FIRST_WAIT
  let waiting: ReturnType<typeof setTimeout> | null = null
  const again = (): void => {
    waiting = setTimeout(start, wait)
    wait = Math.min(wait * 2, LONGEST_WAIT)
  }
  const start = (): void => {
    waiting = null
    openNative({
      connect: () => chrome.runtime.connectNative(HOST),
      lastError: () => chrome.runtime.lastError?.message,
    }).then(({ transport }) => {
      // A caller's number is the daemon run's: a new connection starts with none.
      const callers = new Callers((_caller, scope) => callerTools(scope))
      const ended = (): void => {
        callers.dispose()
        again()
      }
      return serveMachine({
        transport,
        connect,
        tools: (caller, scope, files) => callers.of(caller, scope)(files),
        serverId,
        version: pkg.version,
        log: (text) => consoleLog.info(text),
      }).then((served) => {
        if (!served.served) return ended()
        wait = FIRST_WAIT
        served.ended.then(ended, ended)
      }, ended)
    }, again)
  }
  chrome.runtime.onMessage.addListener((message: unknown) => {
    if (message !== REACHED || waiting === null) return
    clearTimeout(waiting)
    wait = FIRST_WAIT
    start()
  })
  start()
}
