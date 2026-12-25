/**
 * Where a file an agent or an answer names is shown: a note in a tab, and what Obsidian has no view
 * for in the system's file manager, never opened, since Obsidian would hand it to the system, which
 * may run it.
 */
import { beforeEach, expect, mock, test } from 'bun:test'

class TFile {
  constructor(
    readonly path: string,
    readonly extension: string,
  ) {}
}
class FileView {
  readonly file = null
}
class FileSystemAdapter {
  readonly basePath = '/v'
}

const shown: string[] = []
void mock.module('obsidian', () => ({ TFile, FileView, FileSystemAdapter }))
void mock.module('electron', () => ({
  shell: { showItemInFolder: (path: string) => void shown.push(path) },
}))

const { Reveal } = await import('../src/plugin/reveal.ts')

/** Obsidian's own table of which view an extension has; private, so it may be gone one day. */
const VIEWS: Readonly<Record<string, string>> = { md: 'markdown', png: 'image' }
const REGISTRY = {
  views: VIEWS,
  getTypeByExtension(extension: string): string | undefined {
    return this.views[extension]
  },
}

const FILES = ['Plan.md', 'a.png', 'Plan.terminal'].map(
  (path) => new TFile(path, path.split('.').at(-1) ?? ''),
)

function vault(viewRegistry?: typeof REGISTRY) {
  const opened: string[] = []
  const leaf = { openFile: async (file: TFile) => void opened.push(file.path) }
  const app = {
    vault: {
      getAbstractFileByPath: (path: string) => FILES.find((file) => file.path === path) ?? null,
    },
    workspace: {
      iterateRootLeaves: () => undefined,
      getMostRecentLeaf: () => null,
      getLeaf: () => leaf,
      revealLeaf: async () => undefined,
    },
    ...(viewRegistry === undefined ? {} : { viewRegistry }),
  }
  const reveal = new Reveal(app as never, '/v')
  const open = (path: string) => reveal.file(path, null, { beside: false, focus: false })
  return { open, opened, leaf }
}

beforeEach(() => void shown.splice(0))

test('a file Obsidian has a view for opens in a tab', async () => {
  const { open, opened, leaf } = vault(REGISTRY)
  expect(await open('/v/Plan.md')).toBe(leaf as never)
  await open('/v/a.png')
  expect(opened).toEqual(['Plan.md', 'a.png'])
  expect(shown).toEqual([])
})

test('one it has no view for is shown among the files, never opened', async () => {
  const { open, opened } = vault(REGISTRY)
  expect(await open('/v/Plan.terminal')).toBeNull()
  expect(opened).toEqual([])
  expect(shown).toEqual(['/v/Plan.terminal'])
})

test('one outside the vault is shown there too', async () => {
  const { open } = vault(REGISTRY)
  expect(await open('/etc/run.command')).toBeNull()
  expect(shown).toEqual(['/etc/run.command'])
})

test('an Obsidian that does not say which views it has opens what is in the vault', async () => {
  const { open, opened } = vault()
  await open('/v/Plan.md')
  expect(opened).toEqual(['Plan.md'])
})
