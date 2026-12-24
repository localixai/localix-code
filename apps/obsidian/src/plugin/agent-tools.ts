/**
 * The tools a chat gives its agent, served by the plugin itself (the daemon relays the agent's
 * calls to it): the `window` tool every host has, on this window's notes, and Obsidian's own
 * (`note-tools.ts`). Its instructions tell the agent where it is and how notes are linked, so its
 * answers can be pressed and pasted.
 */
import type { McpServerAcp } from '@localix-ai/localixd-sdk'
import type { Toolbox, WindowHost, WindowTab } from '@localix-code/runtime'
import { Keys, lineOf, placeText, textOf, windowTool, withWindow } from '@localix-code/runtime'
import type { App, WorkspaceLeaf } from 'obsidian'
import { FileView, MarkdownView } from 'obsidian'

import type { NoteIndex } from './note-tools.ts'
import { callTool, toolInfos } from './note-tools.ts'
import { selectedLines } from './note-tracker.ts'
import type { Reveal } from './reveal.ts'
import { wholePath } from './vault-paths.ts'

const INSTRUCTIONS =
  'The Obsidian vault this chat is in: its notes are Markdown files in the working folder. ' +
  'Name a note in an answer as a link, `[[Note]]` or `[[Note#Heading]]`: the person opens it with ' +
  'a press. In a note keep what is there: its properties at the top, its links, tags and embeds. ' +
  'Rename or move a note with `rename_note`, never as a file.'

const DESCRIPTION =
  'The Obsidian window the person watches, which this chat is in: the notes and files open in its ' +
  'tabs. Start with `{"action": "list"}`: the vault, then what is open, the one in sight and the ' +
  'lines the person selected. Later give its version back as `since` to read only what changed. ' +
  '`open` a file of the vault by `path`, at a `line`, to show it to the person; `close` a tab.'

export const obsidianServer = (): McpServerAcp & { readonly type: 'acp' } => ({
  type: 'acp',
  name: 'obsidian',
  serverId: `obsidian-${crypto.randomUUID()}`,
})

type FileLeaf = WorkspaceLeaf & { readonly view: FileView }

function openFiles(app: App): readonly FileLeaf[] {
  const open: FileLeaf[] = []
  app.workspace.iterateRootLeaves((leaf) => {
    if (leaf.view instanceof FileView && leaf.view.file !== null) open.push(leaf as FileLeaf)
  })
  return open
}

/** Where the person is in the note of `view`, for one they write in. */
function placeOf(view: FileView): string {
  if (!(view instanceof MarkdownView)) return ''
  const { line } = view.editor.getCursor()
  const lines = selectedLines(view.editor)
  const place =
    lines === null ? { from: line, to: line } : { from: lines.start - 1, to: lines.end - 1 }
  return `, ${placeText({ ...place, empty: lines === null })}`
}

function windowHost(app: App, vault: string, reveal: Reveal): WindowHost {
  const keys = new Keys<WorkspaceLeaf>('f')
  const tabs = (): readonly WindowTab[] => {
    const open = openFiles(app)
    keys.keep(open)
    return open.map((leaf) => ({
      key: keys.of(leaf),
      kind: 'file',
      shown: leaf.view.containerEl.isShown(),
      detail: `${leaf.view.file?.path ?? ''}${placeOf(leaf.view)}`,
    }))
  }
  return {
    kinds: ['file'],
    description: DESCRIPTION,
    state: () => [
      { section: 'Window:', key: 'window:vault', line: `vault: ${app.vault.getName()} (${vault})` },
    ],
    tabs,
    acts: {
      open: async (input) => {
        const path = textOf(input, 'path')
        if (path === null) throw new Error('`path` is needed to open a file')
        const whole = path.startsWith('/') ? path : wholePath(vault, path)
        if (reveal.find(whole) === null) throw new Error(`no file ${path} in this vault`)
        const line = lineOf(input)
        const lines = line === null ? null : { start: line, end: line }
        // The person may be typing: the note comes into sight, the keyboard stays.
        const leaf = await reveal.file(whole, lines, { beside: false, focus: false })
        if (leaf === null) throw new Error(`${path} is no file Obsidian opens`)
        return `${keys.of(leaf)} (file): ${path}${line === null ? '' : `, line ${line} in sight`}`
      },
      close: async (input) => {
        const key = textOf(input, 'tab') ?? ''
        const leaf = keys.find(key, openFiles(app))
        if (leaf === null) throw new Error(`no tab ${key}: \`list\` says what is open`)
        leaf.detach()
        return `closed ${key}`
      },
    },
  }
}

/** Every tool of the window, one toolbox for all its chats. */
export function obsidianTools(parts: {
  readonly app: App
  readonly vault: string
  readonly reveal: Reveal
  readonly index: NoteIndex
}): Toolbox {
  const { app, vault, reveal, index } = parts
  return withWindow(windowTool(windowHost(app, vault, reveal)), {
    instructions: INSTRUCTIONS,
    list: toolInfos,
    call: (name, input) => callTool(index, name, input),
  })
}
