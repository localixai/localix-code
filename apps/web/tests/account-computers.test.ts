/** The relay's list of the account's computers (TERM-150), asked with the page's token, and one
 *  computer taken off it. The rows themselves are read by contracts' `readComputers`. */
import { expect, test } from 'bun:test'

import {
  accountComputers,
  ComputersError,
  forgetComputer,
  seenComputers,
} from '../src/host/account-computers.ts'

const one = {
  device: 'b31af31790447119fe68dd6471dca7a8',
  name: 'desk',
  hostname: 'desk.local',
  platform: 'linux',
  version: '0.11.0',
  admission: 'account',
  remote: true,
  online: true,
  seen: 1,
  noise: 'AA',
  since: 1,
}

const refusing = (status: number) => () => Promise.resolve(new Response('', { status }))

test('the list is asked with the bearer, and a refusal is an error with its status', async () => {
  const asked: { url: string; auth: string | null }[] = []
  const fetcher = (url: string, init?: RequestInit) => {
    asked.push({ url, auth: new Headers(init?.headers).get('authorization') })
    return Promise.resolve(new Response(JSON.stringify([one])))
  }
  expect(await accountComputers('http://r.test/relay/', 'tok', fetcher)).toHaveLength(1)
  expect(asked).toEqual([{ url: 'http://r.test/relay/v1/computers', auth: 'Bearer tok' }])
  const refused = await accountComputers('http://r.test/relay', 'tok', refusing(401)).catch(
    (e: unknown) => e,
  )
  expect(refused).toBeInstanceOf(ComputersError)
  const unread = await accountComputers('http://r.test/relay', 'tok', () =>
    Promise.resolve(new Response('{}')),
  ).catch((e: unknown) => e)
  expect(unread).toBeInstanceOf(ComputersError)
})

test('a computer is taken off with the bearer; one on its link is refused as linked', async () => {
  const asked: { url: string; method: string | undefined }[] = []
  const gone = (url: string, init?: RequestInit) => {
    asked.push({ url, method: init?.method })
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  expect(await forgetComputer('http://r.test/relay', 'tok', one.device, gone)).toBe('removed')
  expect(asked).toEqual([
    { url: `http://r.test/relay/v1/computers/${one.device}`, method: 'DELETE' },
  ])
  expect(await forgetComputer('http://r.test/relay', 'tok', one.device, refusing(409))).toBe(
    'linked',
  )
  const down = await forgetComputer('http://r.test/relay', 'tok', one.device, refusing(503)).catch(
    (e: unknown) => e,
  )
  expect(down).toBeInstanceOf(ComputersError)
})

test('the list is watched with the bearer: read with its revision, then held at it', async () => {
  const asked: { url: string; auth: string | null; signal: AbortSignal | null | undefined }[] = []
  const answering = (status: number, body: string | null) => (url: string, init?: RequestInit) => {
    asked.push({ url, auth: new Headers(init?.headers).get('authorization'), signal: init?.signal })
    return Promise.resolve(new Response(body, { status, headers: { revision: 'r2' } }))
  }
  const cancel = new AbortController()
  const read = await seenComputers(
    'http://r.test/relay',
    'tok',
    { wait: null, signal: cancel.signal },
    answering(200, JSON.stringify([one])),
  )
  expect(read).toMatchObject({ revision: 'r2' })
  const same = await seenComputers(
    'http://r.test/relay',
    'tok',
    { wait: 'r2', signal: cancel.signal },
    answering(304, null),
  )
  expect(same).toEqual({ computers: null, revision: 'r2' })
  expect(asked).toEqual([
    { url: 'http://r.test/relay/v1/computers', auth: 'Bearer tok', signal: cancel.signal },
    { url: 'http://r.test/relay/v1/computers?wait=r2', auth: 'Bearer tok', signal: cancel.signal },
  ])
  const busy = await seenComputers(
    'http://r.test/relay',
    'tok',
    { wait: 'r2', signal: cancel.signal },
    refusing(429),
  ).catch((e: unknown) => e)
  expect(busy).toBeInstanceOf(Error)
})
