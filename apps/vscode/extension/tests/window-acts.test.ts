/**
 * What the `window` tool does to a file's tab in VS Code: a file opened is shown and its unsaved
 * changes said, and a key that names no tab is refused in the same words by every act.
 */
import { expect, test } from 'bun:test'

import type { TerminalCapture } from '../src/context/terminal-capture.ts'
import { standInVscode } from './support/vscode.ts'

const uri = (path: string) => ({ scheme: 'file', fsPath: path, toString: () => `file://${path}` })
const text = '# shop\n'
const doc = { uri: uri('/shop/README.md'), isDirty: false, getText: () => text }
const shown: unknown[] = []

standInVscode({
  Uri: { file: uri },
  Position: class {
    constructor(readonly line: number) {}
  },
  Range: class {
    constructor(readonly start: { readonly line: number }) {}
  },
  window: {
    terminals: [],
    tabGroups: { all: [] },
    showTextDocument: async (
      at: { readonly fsPath: string },
      options: { readonly selection?: { readonly start: { readonly line: number } } },
    ) => {
      shown.push([at.fsPath, options.selection?.start.line])
      return { document: doc }
    },
  },
  workspace: {
    workspaceFolders: [{ name: 'shop', uri: uri('/shop') }],
    textDocuments: [doc],
    getWorkspaceFolder: () => ({}),
    asRelativePath: (at: { readonly fsPath: string }) => at.fsPath.replace('/shop/', ''),
    openTextDocument: async () => doc,
    fs: { readFile: async () => new TextEncoder().encode(text) },
  },
})
const { WindowActs } = await import('../src/mcp/window-acts.ts')
const { WindowTabs } = await import('../src/mcp/window-tabs.ts')

const acts = () => {
  const none: unknown = {}
  const terminals = none as TerminalCapture
  return new WindowActs(new WindowTabs(terminals), terminals).acts()
}

test('a file opened is shown at its line, and what the person has not saved in it is said', async () => {
  const { open } = acts()
  const asked = { action: 'open', path: 'README.md', line: 3 }
  expect(await open?.(asked)).toBe('f1 (file): README.md, line 3 in sight')
  expect(shown).toEqual([['/shop/README.md', 2]])
  doc.isDirty = true
  expect(await open?.(asked)).toBe(
    'f1 (file): README.md, line 3 in sight; the person has changes in it not saved: the file on disk is older',
  )
})

test('a tab that is not there is said to be missing, whatever was asked of it', async () => {
  const { interact, screenshot, close } = acts()
  for (const act of [interact, screenshot, close]) {
    const said = await act?.({ tab: 'f9' }).then(String, String)
    expect(said).toBe('Error: no tab f9: `list` says what is open')
  }
})
