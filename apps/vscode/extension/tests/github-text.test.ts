/**
 * What the agent gets of a GitHub issue or pull request, over a stand-in for GitHub that pages its
 * lists as the real one does (comments oldest first, at most 100 a page): the latest comments are
 * the newest however many there are, and a list of files that was cut says of how many.
 */
import { afterEach, describe, expect, test } from 'bun:test'

import type { Log } from '@localix-code/runtime'

import { standInVscode } from './support/vscode.ts'

standInVscode({ authentication: { getSession: () => Promise.resolve(undefined) } })
const { GitHub } = await import('../src/github/github-api.ts')

const real = globalThis.fetch
afterEach(() => {
  globalThis.fetch = real
})

/** The page of `all` that `url` asks for, as GitHub cuts it. */
const paged = (url: URL, all: readonly unknown[]) => {
  const per = Math.min(100, Number(url.searchParams.get('per_page') ?? 30))
  const page = Number(url.searchParams.get('page') ?? 1)
  return all.slice((page - 1) * per, page * per)
}

const numbered = <T>(count: number, make: (n: number) => T) =>
  Array.from({ length: count }, (_, at) => make(at + 1))

/** GitHub with one item of `comments` comments and `files` changed files; what it was asked. */
function gitHub(comments: number, files = 0): string[] {
  const asked: string[] = []
  const ways: Readonly<Record<string, (url: URL) => unknown>> = {
    '/repos/o/r/issues/7': () => ({ number: 7, title: 'It breaks', comments, body: 'Body' }),
    '/repos/o/r/issues/7/comments': (url) =>
      paged(
        url,
        numbered(comments, (n) => ({ user: { login: 'bo' }, body: `comment ${n}.` })),
      ),
    '/repos/o/r/pulls/7': () => ({ number: 7, title: 'It breaks', changed_files: files }),
    '/repos/o/r/pulls/7/files': (url) =>
      paged(
        url,
        numbered(files, (n) => ({ filename: `f${n}.ts`, additions: 1, deletions: 0 })),
      ),
  }
  globalThis.fetch = ((input: string) => {
    const url = new URL(input)
    asked.push(url.pathname + url.search)
    const way = ways[url.pathname]
    return Promise.resolve(
      way === undefined ? new Response('', { status: 404 }) : Response.json(way(url)),
    )
  }) as typeof fetch
  return asked
}

const log = { info: () => undefined } as unknown as Log
const said = (text: string | null): readonly number[] =>
  [...(text ?? '').matchAll(/comment (\d+)\./g)].map((found) => Number(found[1]))

describe('an issue’s latest comments', () => {
  test('are the newest ten, oldest of them first, however many it has', async () => {
    for (const count of [10, 11, 100, 101, 137, 250]) {
      gitHub(count)
      const text = await new GitHub(log).text('issues', 'o/r', 7)
      expect(said(text)).toEqual(Array.from({ length: 10 }, (_, at) => count - 9 + at))
      expect(text).toContain('Latest comments (10):')
    }
  })

  test('are all of them when they are few, and none are asked for when there are none', async () => {
    gitHub(3)
    expect(said(await new GitHub(log).text('issues', 'o/r', 7))).toEqual([1, 2, 3])
    const asked = gitHub(0)
    expect(await new GitHub(log).text('issues', 'o/r', 7)).not.toContain('Latest comments')
    expect(asked).toEqual(['/repos/o/r/issues/7'])
  })
})

describe('a pull request’s changed files', () => {
  test('are counted whole when the list was cut', async () => {
    gitHub(0, 240)
    const text = await new GitHub(log).text('pulls', 'o/r', 7)
    expect(text).toContain('Changed files (100 of 240):\nf1.ts (+1 -0)')
  })

  test('are listed with their count when they all came', async () => {
    for (const files of [2, 100]) {
      gitHub(0, files)
      expect(await new GitHub(log).text('pulls', 'o/r', 7)).toContain(`Changed files (${files}):`)
    }
  })
})
