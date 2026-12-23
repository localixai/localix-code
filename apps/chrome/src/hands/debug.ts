/**
 * Chrome's debugger as the hands use it (`chrome.debugger`): attached to a tab, the commands of
 * the DevTools protocol typed by their names, the tab's events, and its end, by the person's own
 * word (Cancel on the bar Chrome shows meanwhile) or the tab's. The one place that names
 * `chrome.debugger`; a test hands a fake. Only a tab is ever driven: nothing here reads or
 * changes the browser's cookies, storage or permissions, or reaches a target that is no tab.
 */
import type { ProtocolMapping } from 'devtools-protocol/types/protocol-mapping.d.ts'

/** The protocol's commands the hands send: a closed list, all of one page. */
type Method = keyof Pick<
  ProtocolMapping.Commands,
  | 'Page.enable'
  | 'Page.captureScreenshot'
  | 'Page.getLayoutMetrics'
  | 'Page.handleJavaScriptDialog'
  | 'Page.setInterceptFileChooserDialog'
  | 'Emulation.setFocusEmulationEnabled'
  | 'Input.dispatchMouseEvent'
  | 'Input.dispatchKeyEvent'
  | 'Input.dispatchDragEvent'
  | 'Input.insertText'
  | 'Input.setInterceptDrags'
  | 'Network.enable'
  | 'Runtime.enable'
  | 'Runtime.callFunctionOn'
  | 'DOM.resolveNode'
>
type Params<M extends Method> = ProtocolMapping.Commands[M]['paramsType']
type Result<M extends Method> = ProtocolMapping.Commands[M]['returnType']

/** Sends one command to a held tab. */
export type Send = <M extends Method>(method: M, ...params: Params<M>) => Promise<Result<M>>

/** What is heard of the tabs held. */
interface Heard {
  readonly event: (tab: number, method: string, params: unknown) => void
  /** The debugger left the tab: the person ended it, or the tab did. */
  readonly ended: (tab: number, byPerson: boolean) => void
}

export interface Debug {
  readonly attach: (tab: number) => Promise<void>
  readonly detach: (tab: number) => Promise<void>
  readonly send: (tab: number) => Send
  readonly listen: (heard: Heard) => void
}

/** The protocol's version the commands above are of. */
const VERSION = '1.3'

/** Chrome's refusal of a tab this extension holds already: another of its pages does, and what one
 *  of them holds is every one's to send to and to hear. */
const OURS = /already attached/i

/** Chrome's own. */
export const chromeDebug: Debug = {
  attach: async (tab) => {
    await chrome.debugger.attach({ tabId: tab }, VERSION).catch((error: unknown) => {
      if (!OURS.test(String(error))) throw error
    })
  },
  detach: (tab) => chrome.debugger.detach({ tabId: tab }),
  send:
    (tab) =>
    async (method, ...params) =>
      (await chrome.debugger.sendCommand({ tabId: tab }, method, params[0] ?? {})) as never,
  listen: ({ event, ended }) => {
    chrome.debugger.onEvent.addListener((source, method, params) => {
      if (source.tabId !== undefined) event(source.tabId, method, params)
    })
    chrome.debugger.onDetach.addListener((source, reason) => {
      if (source.tabId !== undefined) ended(source.tabId, reason === 'canceled_by_user')
    })
  },
}
