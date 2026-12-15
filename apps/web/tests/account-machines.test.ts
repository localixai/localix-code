/** The relay's machine list read at the edge, asked with the page's token. */
import { expect, test } from 'bun:test'

import { accountMachines, MachinesError, readMachines } from '../src/host/account-machines.ts'

const one = {
  device: 'b31af31790447119fe68dd6471dca7a8',
  name: 'desk',
  hostname: 'desk.local',
  version: '0.8.0',
  noise: 'AA',
  since: 1,
}

test('a list of machines is read, anything else is not', () => {
  expect(readMachines(JSON.stringify([one]))).toEqual([
    { device: one.device, name: 'desk', hostname: 'desk.local', version: '0.8.0', since: 1 },
  ])
  expect(readMachines('[]')).toEqual([])
  expect(readMachines(JSON.stringify([{ ...one, device: 'XYZ' }]))).toBeNull()
  expect(readMachines('{}')).toBeNull()
  expect(readMachines('nope')).toBeNull()
})

const refusing = () => Promise.resolve(new Response('', { status: 401 }))

test('the list is asked with the bearer, and a refusal is an error with its status', async () => {
  const asked: { url: string; auth: string | null }[] = []
  const fetcher = (url: string, init?: RequestInit) => {
    asked.push({ url, auth: new Headers(init?.headers).get('authorization') })
    return Promise.resolve(new Response(JSON.stringify([one])))
  }
  expect(await accountMachines('http://r.test/relay/', 'tok', fetcher)).toHaveLength(1)
  expect(asked).toEqual([{ url: 'http://r.test/relay/v1/machines', auth: 'Bearer tok' }])
  const refused = await accountMachines('http://r.test/relay', 'tok', refusing).catch(
    (e: unknown) => e,
  )
  expect(refused).toBeInstanceOf(MachinesError)
})
