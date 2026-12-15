/**
 * What the agent's hands' probe posts through in a page (TERM-136), put in before it in Localix's
 * own content world: `window.ipc.postMessage`, the way the probe sends every reply
 * (`packages/hands` probe/start.ts), carried to Localix's message handler, which only this world
 * reaches, as `{"kind":"hands","body"}`. A world that has it already keeps the first.
 */
;(function () {
  if (Object.hasOwn(globalThis, 'ipc')) return
  const handler = globalThis.webkit.messageHandlers.localixPages
  const post = handler.postMessage.bind(handler)
  const stringify = JSON.stringify
  Object.defineProperty(globalThis, 'ipc', {
    value: Object.freeze({
      postMessage: (body) => post(stringify({ kind: 'hands', body: String(body) })),
    }),
  })
})()
