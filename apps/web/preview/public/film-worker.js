/**
 * The films of the page in a browser (TERM-174): a player asks `film/<name>` for the parts it wants,
 * and this asks the page whose player it is, which reads them from the computer
 * (`src/host/film/worker-door.ts`). It remembers and keeps nothing, takes the bytes only as the
 * player takes them, and leaves every other request to the network. A name no open film of that page
 * has is not found.
 */
// The words between this and the page: both say which they speak.
const SPEAKS = 1

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (event) => {
  const { request, clientId } = event
  const { origin, pathname } = new URL(request.url)
  const name = /\/film\/([0-9a-f]{48})$/.exec(pathname)?.[1]
  if (origin === self.location.origin && name !== undefined)
    event.respondWith(answer(request, clientId, name))
})

const none = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })

async function answer(request, clientId, name) {
  const page = await self.clients.get(clientId)
  if (!page) return none()
  const { port1: port, port2 } = new MessageChannel()
  const heard = []
  const waits = []
  port.addEventListener('message', ({ data }) =>
    waits.length > 0 ? waits.shift()(data) : heard.push(data),
  )
  port.start()
  const next = () => new Promise((got) => (heard.length > 0 ? got(heard.shift()) : waits.push(got)))
  const ask = { film: SPEAKS, name, method: request.method, range: request.headers.get('range') }
  page.postMessage(ask, [port2])
  const { status, fields } = await next()
  if (status === 404) return none()
  const headers = new Headers(fields)
  headers.set('Cache-Control', 'no-store')
  if (request.method !== 'GET' || status === 416) return new Response(null, { status, headers })
  const body = new ReadableStream(
    {
      async pull(stream) {
        port.postMessage('more')
        const { bytes, failed } = await next()
        if (bytes) stream.enqueue(new Uint8Array(bytes))
        else if (failed) stream.error(new Error('the film cannot be read'))
        else stream.close()
      },
      cancel: () => port.postMessage('gone'),
    },
    { highWaterMark: 0 },
  )
  return new Response(body, { status, headers })
}
