/**
 * A project's Git reads, kept while the project is watched (`kept-reads.ts`): one answer serves
 * every reader that asks the same thing, and a change asks again only the repositories it
 * touched. Before, each `files/changed` had every reader ask every repository of the project
 * again (in a project of twenty repositories about fifty calls a change, a hundred frames a
 * second while a build ran). Nothing is trusted while no one watches, and anything the page
 * changes itself is asked anew.
 */
import { describe, expect, test } from 'bun:test'

import { standIn } from '../src/daemon-files.ts'
import { keptReads } from '../src/kept-reads.ts'

const ROOT = '/work/lab'
const STATUS = '_ai.localix/git/status'
const REPOS = '_ai.localix/git/repositories'

/** A daemon that counts what it is asked and answers each call with its own number. */
function daemon() {
  const asked: string[] = []
  const request = standIn(async (method, params) => {
    const given = (params as { readonly root?: unknown }).root
    const root = typeof given === 'string' ? given : ''
    asked.push(`${method.split('/').slice(1).join('/')} ${root.slice(ROOT.length) || '/'}`)
    return { n: asked.length }
  })
  return { asked, request }
}

const at = (folder: string) => ({ root: folder === '' ? ROOT : `${ROOT}/${folder}` })

describe('a watched project’s Git reads', () => {
  test('readers that ask the same thing at once share one call', async () => {
    const { asked, request } = daemon()
    const kept = keptReads(request, ROOT)
    const [a, b, c] = await Promise.all([
      kept.request(STATUS, at('api')),
      kept.request(STATUS, at('api')),
      kept.request(STATUS, at('api')),
    ])
    expect(asked).toEqual(['git/status /api'])
    expect(a).toBe(b)
    expect(b).toBe(c)
  })

  test('with no one watching every read asks the daemon', async () => {
    const { asked, request } = daemon()
    const kept = keptReads(request, ROOT)
    await kept.request(STATUS, at('api'))
    await kept.request(STATUS, at('api'))
    expect(asked).toHaveLength(2)
  })

  test('while watched an answer is kept, and a change asks again only what it touched', async () => {
    const { asked, request } = daemon()
    const kept = keptReads(request, ROOT)
    kept.watched(true)
    for (const folder of ['', 'api', 'web']) await kept.request(STATUS, at(folder))
    await kept.request(REPOS, { root: ROOT })
    asked.length = 0
    // A file changed inside `api`: its repository and the project's own (which holds the folder)
    // are asked again; `web` and the list of repositories are not.
    kept.changed({ dirs: ['api/src'], git: false })
    for (const folder of ['', 'api', 'web']) await kept.request(STATUS, at(folder))
    await kept.request(REPOS, { root: ROOT })
    expect(asked).toEqual(['git/status /', 'git/status /api'])
  })

  test('a change under .git, or too much to say, asks everything again', async () => {
    const { asked, request } = daemon()
    const kept = keptReads(request, ROOT)
    kept.watched(true)
    const all = async () => {
      for (const folder of ['', 'api']) await kept.request(STATUS, at(folder))
      await kept.request(REPOS, { root: ROOT })
    }
    await all()
    asked.length = 0
    kept.changed({ dirs: [], git: true })
    await all()
    expect(asked).toHaveLength(3)
    asked.length = 0
    kept.changed({ dirs: null, git: false })
    await all()
    expect(asked).toHaveLength(3)
  })
})

describe('what is never kept', () => {
  test('an answer that was under way when the change came is not kept', async () => {
    const asked: string[] = []
    const waiting: ((value: unknown) => void)[] = []
    const release = (value: unknown) => waiting.shift()?.(value)
    const request = standIn((method) => {
      asked.push(method)
      return new Promise((done) => {
        waiting.push(done)
      })
    })
    const kept = keptReads(request, ROOT)
    kept.watched(true)
    const early = kept.request(STATUS, at('api'))
    kept.changed({ dirs: ['api'], git: false })
    release({ stale: true })
    await early
    // What was read before the change says nothing of after it: the next reader asks.
    const late = kept.request(STATUS, at('api'))
    expect(asked).toHaveLength(2)
    release({ fresh: true })
    expect(await late).toEqual({ fresh: true })
  })

  test('what the page changes itself is asked anew, and a failed read is not kept', async () => {
    const { asked, request } = daemon()
    const kept = keptReads(request, ROOT)
    kept.watched(true)
    await kept.request(STATUS, at('api'))
    await kept.request(
      '_ai.localix/git/stage' as never,
      { root: `${ROOT}/api`, paths: ['a'] } as never,
    )
    await kept.request(STATUS, at('api'))
    expect(asked).toEqual(['git/status /api', 'git/stage /api', 'git/status /api'])
    const failing = keptReads(
      standIn(() => Promise.reject(new Error('gone'))),
      ROOT,
    )
    failing.watched(true)
    const failed = async () =>
      failing.request(STATUS, at('api')).then(
        () => 'answered',
        (error: unknown) => String(error),
      )
    expect(await failed()).toContain('gone')
    expect(await failed()).toContain('gone')
  })

  test('once no one watches, nothing kept is trusted', async () => {
    const { asked, request } = daemon()
    const kept = keptReads(request, ROOT)
    kept.watched(true)
    await kept.request(STATUS, at('api'))
    kept.watched(false)
    await kept.request(STATUS, at('api'))
    kept.watched(true)
    await kept.request(STATUS, at('api'))
    expect(asked).toHaveLength(3)
  })
})

describe('a watch that is not there', () => {
  test('a watch localixd dropped is trusted for nothing until the project is reached again', async () => {
    const { asked, request } = daemon()
    const kept = keptReads(request, ROOT)
    kept.watched(true)
    await kept.request(STATUS, at('api'))
    kept.lost()
    await kept.request(STATUS, at('api'))
    await kept.request(STATUS, at('api'))
    expect(asked).toHaveLength(3)
    kept.found()
    await kept.request(STATUS, at('api'))
    await kept.request(STATUS, at('api'))
    expect(asked).toHaveLength(4)
  })

  test('an answer with no word of a change for ten seconds is asked again at its next read', async () => {
    const { asked, request } = daemon()
    let clock = 0
    const kept = keptReads(request, ROOT, () => clock)
    kept.watched(true)
    await kept.request(STATUS, at('api'))
    clock = 9_000
    await kept.request(STATUS, at('api'))
    expect(asked).toHaveLength(1)
    clock = 10_000
    await kept.request(STATUS, at('api'))
    expect(asked).toHaveLength(2)
  })
})
