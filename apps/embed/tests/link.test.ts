/** The page's end of the port: connections in their order, and screens that never answer. */
import { expect, test } from 'bun:test'

import { links, screens } from '../src/link.ts'
import type { FromPage } from '../src/protocol.ts'

const wire = () => {
  const sent: FromPage[] = []
  return { sent, port: { postMessage: (m: FromPage) => void sent.push(m) } }
}

test('what comes before anyone listens is heard first, and the end is heard once', async () => {
  const { sent, port } = wire()
  const way = links(port)
  const opening = way.connect()
  expect(sent).toEqual([{ type: 'connect', link: 1 }])
  way.heard({ type: 'open', link: 1 })
  way.heard({ type: 'said', link: 1, text: 'a' })
  const transport = await opening
  const heard: unknown[] = []
  transport.start({
    message: (text) => heard.push(text),
    value: () => undefined,
    end: (why) => heard.push(String(why)),
  })
  way.heard({ type: 'said', link: 1, text: 'b' })
  way.heard({ type: 'closed', link: 1, why: 'gone' })
  way.heard({ type: 'closed', link: 1, why: 'again' })
  transport.send('late')
  expect(heard).toEqual(['a', 'b', 'Error: gone'])
  expect(sent).toHaveLength(1)
})

test('a connection that does not open says why', async () => {
  const { port } = wire()
  const way = links(port)
  const opening = way.connect()
  way.heard({ type: 'closed', link: 1, why: 'localixd is not installed' })
  expect(await opening.catch(String)).toBe('Error: localixd is not installed')
})

test('a screen that is not told in time is left out', async () => {
  const { port } = wire()
  const asked = screens(port, 5)
  const [first, second] = [asked.read('a'), asked.read('b')]
  asked.heard({ type: 'text', ask: 2, text: 'the text' })
  expect(await second).toBe('the text')
  expect(await first).toBeNull()
})
