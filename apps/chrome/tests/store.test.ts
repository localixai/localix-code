/** `scripts/store.ts` against a stand-in for the Chrome Web Store's API. */
import { afterEach, expect, test } from 'bun:test'

import { send } from '../scripts/store.ts'

const zip = new Blob(['the package'])
const failure = (sent: Promise<string>): Promise<string> =>
  sent.then(
    () => 'sent',
    (error: unknown) => String(error),
  )
let server: ReturnType<typeof Bun.serve> | undefined
afterEach(() => server?.stop(true))

/** A store that answers each act with the next of its answers, and what it was asked. */
function store(answers: Record<string, readonly unknown[]>) {
  const asked: string[] = []
  const left = new Map(Object.entries(answers).map(([act, all]) => [act, [...all]]))
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const act = new URL(request.url).pathname.split(':').at(-1) ?? ''
      const body = await request.text()
      asked.push(`${request.method} ${act}${body === '' ? '' : ` ${body}`}`)
      expect(request.headers.get('authorization')).toBe('Bearer token')
      const answer = left.get(act)?.shift()
      return answer === undefined
        ? new Response('no such version', { status: 400 })
        : Response.json(answer)
    },
  })
  return { asked, at: { origin: server.url.origin, token: 'token', pauseMs: 1 } }
}
const revision = (state: string, crxVersion: string) => ({
  state,
  distributionChannels: [{ crxVersion }],
})
const old = { publishedItemRevisionStatus: revision('PUBLISHED', '0.2.1') }

test('a new version is uploaded, waited for and submitted', async () => {
  const { asked, at } = store({
    fetchStatus: [
      old,
      { ...old, lastAsyncUploadState: 'IN_PROGRESS' },
      { ...old, lastAsyncUploadState: 'SUCCEEDED' },
    ],
    upload: [{ uploadState: 'IN_PROGRESS' }],
    publish: [{ state: 'PENDING_REVIEW' }],
  })
  expect(await send(at, zip, '0.2.2')).toBe('0.2.2 is submitted: PENDING_REVIEW')
  expect(asked).toEqual([
    'GET fetchStatus',
    'POST upload the package',
    'GET fetchStatus',
    'GET fetchStatus',
    'POST publish',
  ])
})

test('a version published or in review is not sent again', async () => {
  const review = { ...old, submittedItemRevisionStatus: revision('PENDING_REVIEW', '0.2.2') }
  const { asked, at } = store({ fetchStatus: [old, review] })
  expect(await send(at, zip, '0.2.1')).toContain('published already')
  expect(await send(at, zip, '0.2.2')).toContain('PENDING_REVIEW')
  expect(asked).toEqual(['GET fetchStatus', 'GET fetchStatus'])
})

test('a refused upload stops it before anything is submitted', async () => {
  const failed = store({ fetchStatus: [old], upload: [{ uploadState: 'FAILED' }] })
  expect(await failure(send(failed.at, zip, '0.2.2'))).toContain('FAILED')
  expect(failed.asked).not.toContain('POST publish')
  await server?.stop(true)
  const refused = store({ fetchStatus: [old] })
  expect(await failure(send(refused.at, zip, '0.2.2'))).toContain('400')
})
