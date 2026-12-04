//! A change shown in the window: one file's, or a turn's, each file made a patch of the whole
//! file and asked of the window as one Changes tab.
import { describe, expect, test } from 'bun:test'
import { comparePorts } from './compare'

describe('comparePorts', () => {
  test('one file\'s change is a Changes tab of that file, the whole file in its patch', async () => {
    const asks: Record<string, unknown>[] = []
    await comparePorts((ask) => asks.push(ask)).diff('/w/src/a.ts', 'a.ts (Edit)', 'one\ntwo\nthree\n', 'one\n2\nthree\n')
    expect(asks).toHaveLength(1)
    const [ask] = asks
    expect(ask).toMatchObject({ llx: 'compare', title: 'a.ts (Edit)', files: [{ path: '/w/src/a.ts', added: 1, removed: 1 }] })
    const patch = (ask?.['files'] as { patch: string }[])[0]?.patch ?? ''
    expect(patch).toContain('@@ -1,3 +1,3 @@')
    expect(patch).toContain('-two\n+2')
  })

  test('a turn\'s changes are one tab of every file', async () => {
    const asks: Record<string, unknown>[] = []
    await comparePorts((ask) => asks.push(ask)).changes('2 files changed', [
      { path: '/w/a.ts', before: 'a\n', after: 'b\n' },
      { path: '/w/new.ts', before: '', after: 'new\n' },
    ])
    const files = asks[0]?.['files'] as { path: string; added: number; removed: number }[]
    expect(files.map((file) => [file.path, file.added, file.removed])).toEqual([['/w/a.ts', 1, 1], ['/w/new.ts', 1, 0]])
  })
})
