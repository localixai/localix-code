//! An ACP request table over the tab's link; no WebView or React dependency.
import { errorDetail } from './errors'

export function createRpc(send, asked, notified) {
  let nextId = 1
  const pending = new Map()
  const message = (fields) => send({ jsonrpc: '2.0', ...fields })
  return {
    send: message,
    call(method, params) {
      return new Promise((resolve, reject) => {
        const id = nextId++
        pending.set(id, { resolve, reject })
        try { message({ id, method, params }) }
        catch (error) { pending.delete(id); reject(error) }
      })
    },
    receive(value) {
      if (!value || typeof value !== 'object') return
      const { id, method, params, result, error } = value
      if (typeof method === 'string') {
        if (id === undefined) notified(method, params)
        else asked(id, method, params || {})
        return
      }
      const request = pending.get(id)
      if (!request) return
      pending.delete(id)
      if (error) request.reject(new Error(errorDetail(error)))
      else request.resolve(result)
    },
    disconnect(detail) {
      for (const request of pending.values()) request.reject(new Error(detail))
      pending.clear()
    },
  }
}
