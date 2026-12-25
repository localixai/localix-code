/**
 * A page paired with this computer's localixd: each way a pairing fails is its own (no code, nobody
 * there, no invite, an answer that is none), and a paired stream that is refused ends once with the
 * kind a host acts on. The daemon here is a socket that closes as `docs/link.md` says a daemon
 * does; the handshake itself is held to the daemon's own vectors (`xxpsk3.test.ts`, `ik.test.ts`).
 */
import { afterEach, expect, test } from 'bun:test'

import { PairError, pairThisComputer, pairedTransport, webCrypto } from '../src/index.ts'

const CODE = '7K3M-9QPX-T2HV'
const running: { stop: (now: boolean) => unknown }[] = []
afterEach(() => running.splice(0).map((server) => server.stop(true)))

/** A daemon's port that answers each first frame with `answer`; the frames it was sent, and its first
 *  socket's close. */
function port(
  answer: (socket: {
    close: (code: number, why: string) => void
    send: (text: string) => void
  }) => void,
) {
  const heard: Uint8Array[] = []
  const closed = Promise.withResolvers<void>()
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: (request, self) =>
      self.upgrade(request) ? undefined : new Response('no', { status: 426 }),
    websocket: {
      message(socket, frame) {
        heard.push(new Uint8Array(frame as unknown as ArrayBuffer))
        answer(socket)
      },
      close: () => closed.resolve(),
    },
  })
  running.push(server)
  return { address: `ws://127.0.0.1:${server.port}/v1/local`, heard, closed: closed.promise }
}

const failure = (address: string, code = CODE): Promise<string> =>
  pairThisComputer(webCrypto, { address, code, name: 'Figma' }).then(
    () => 'paired',
    (error: unknown) => (error instanceof PairError ? error.failure : String(error)),
  )

test('each way a pairing fails is said as its own', async () => {
  const closing = (code: number) => port((socket) => socket.close(code, 'no')).address
  const gone = port(() => undefined)
  running.splice(0).map((server) => server.stop(true))
  expect(await failure(gone.address, 'not a code')).toBe('not_a_code')
  expect(await failure(gone.address)).toBe('unreachable')
  expect(await failure(closing(4403))).toBe('no_invite')
  expect(await failure(closing(4426))).toBe('protocol')
  expect(await failure(port((socket) => socket.send('hello')).address)).toBe('protocol')
})

test('the first frame names the code’s invite and carries neither the code nor the name', async () => {
  const { address, heard } = port((socket) => socket.close(4403, 'no_invite'))
  await failure(address, ' 7k3m 9qpx t2hv ')
  const [first] = heard
  expect(first?.[0]).toBe(0x02)
  expect(Buffer.from(first ?? []).toString('hex', 1, 17)).toBe('0121137c3eb14b8d52a51d92c8b59e12')
  expect(Buffer.from(first ?? []).includes('Figma')).toBe(false)
})

test('a refused stream ends once, with the kind a host acts on', async () => {
  const paired = {
    machine: (await webCrypto.bareAgreement()).public,
    own: await webCrypto.bareAgreement(),
  }
  const ends = (address: string): Promise<readonly unknown[]> =>
    new Promise((done) => {
      const told: unknown[] = []
      const transport = pairedTransport(webCrypto, address, paired)
      transport.start({
        message: () => told.push('message'),
        value: () => told.push('value'),
        end: (reason) => {
          told.push((reason as { readonly kind: string }).kind)
          transport.close()
          setTimeout(() => done(told), 10)
        },
      })
      transport.send('{}')
    })
  const closing = (code: number) => port((socket) => socket.close(code, 'no')).address
  expect(await ends(closing(4403))).toEqual(['trust'])
  expect(await ends(closing(4400))).toEqual(['protocol'])
  expect(await ends(closing(1000))).toEqual(['transient'])
  const gone = port(() => undefined).address
  running.splice(0).map((server) => server.stop(true))
  expect(await ends(gone)).toEqual(['offline'])
})

test('an attempt let go while its port opens leaves no socket open and sends nothing', async () => {
  const { address, heard, closed } = port(() => undefined)
  const paired = {
    machine: (await webCrypto.bareAgreement()).public,
    own: await webCrypto.bareAgreement(),
  }
  const transport = pairedTransport(webCrypto, address, paired)
  const ends: unknown[] = []
  transport.start({
    message: () => undefined,
    value: () => undefined,
    end: (reason) => void ends.push((reason as { readonly kind: string }).kind),
  })
  transport.send('{}')
  transport.close()
  await closed
  expect(heard).toEqual([])
  expect(ends).toEqual(['closed'])
})
