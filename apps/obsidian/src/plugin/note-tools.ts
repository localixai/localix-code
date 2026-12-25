/**
 * What Obsidian can do for a chat's agent that its files alone do not say: how a note is linked,
 * which notes hold a tag or a property, and a note renamed with every link to it kept. Pure over
 * `NoteIndex` (`note-index.ts` is Obsidian's), each tool with its words and its answer.
 */
import type { ToolInfo, ToolOutput } from '@localix-code/runtime'
import { textOf } from '@localix-code/runtime'

/** The notes as the tools read them; every path is the vault's own. */
export interface NoteIndex {
  /** The note `name` leads to: a path, or a name as a `[[link]]` has it; null when there is none. */
  readonly find: (name: string) => string | null
  readonly links: (path: string) => {
    readonly to: readonly string[]
    readonly from: readonly string[]
    /** Names it links that no note has. */
    readonly missing: readonly string[]
  }
  readonly notes: () => readonly IndexedNote[]
  readonly rename: (from: string, to: string) => Promise<void>
}

interface IndexedNote {
  readonly path: string
  /** With their `#`. */
  readonly tags: readonly string[]
  readonly properties: Readonly<Record<string, unknown>>
}

type Input = Readonly<Record<string, unknown>>

interface Tool {
  readonly info: ToolInfo
  readonly run: (index: NoteIndex, input: Input) => string | Promise<string>
}

/** The most notes one answer names. */
const MOST = 200

const NOTE = {
  type: 'string',
  description: 'The note: its path in the vault, or its name as a [[link]] has it.',
}

function noteOf(index: NoteIndex, input: Input, key: string): string {
  const name = textOf(input, key)
  if (name === null) throw new Error(`\`${key}\` is needed`)
  const path = index.find(name.replace(/^\[\[|\]\]$/g, ''))
  if (path === null) throw new Error(`no note ${name} in this vault`)
  return path
}

function listed(title: string, paths: readonly string[]): string {
  if (paths.length === 0) return `${title}: none`
  const more = paths.length > MOST ? [`and ${paths.length - MOST} more`] : []
  return [`${title}:`, ...paths.slice(0, MOST).map((path) => `- ${path}`), ...more].join('\n')
}

/** `tag` with its `#`, held by the note itself or by a tag under it (`#work` by `#work/plan`). */
function holdsTag(note: IndexedNote, tag: string): boolean {
  const wanted = `#${tag.replace(/^#/, '')}`.toLowerCase()
  return note.tags.some((each) => {
    const has = each.toLowerCase()
    return has === wanted || has.startsWith(`${wanted}/`)
  })
}

function holdsProperty(note: IndexedNote, name: string, value: string | null): boolean {
  const key = Object.keys(note.properties).find((each) => each.toLowerCase() === name.toLowerCase())
  if (key === undefined) return false
  if (value === null) return true
  const held = note.properties[key]
  return (Array.isArray(held) ? held : [held]).some(
    (each) => String(each).toLowerCase() === value.toLowerCase(),
  )
}

/** A file's extension with its dot; '' for one with none. */
const extensionOf = (path: string): string => /[^/](\.[^./]+)$/.exec(path)?.[1] ?? ''

/** `path` with the extension its file has: a dot in a new name ("Release 1.2") begins none. */
const withExtension = (path: string, extension: string): string =>
  path.toLowerCase().endsWith(extension.toLowerCase()) ? path : `${path}${extension}`

const TOOLS: Readonly<Record<string, Tool>> = {
  note_links: {
    info: {
      name: 'note_links',
      description:
        'How a note is linked: the notes it links to, the notes that link to it, and the names it links that no note has yet.',
      inputSchema: { type: 'object', properties: { note: NOTE }, required: ['note'] },
      annotations: { readOnlyHint: true },
    },
    run: (index, input) => {
      const path = noteOf(index, input, 'note')
      const { to, from, missing } = index.links(path)
      return [
        path,
        listed('Links to', to),
        listed('Linked from', from),
        listed('Not written yet', missing),
      ].join('\n\n')
    },
  },
  find_notes: {
    info: {
      name: 'find_notes',
      description:
        'The notes that hold a tag (the tags under it too), a property, or both, as Obsidian reads them. To find words in notes, search the files.',
      inputSchema: {
        type: 'object',
        properties: {
          tag: { type: 'string', description: 'A tag, `project` or `project/active`.' },
          property: { type: 'string', description: 'A property of the note, by its name.' },
          value: { type: 'string', description: "The property's value; none: any." },
        },
      },
      annotations: { readOnlyHint: true },
    },
    run: (index, input) => {
      const [tag, property] = [textOf(input, 'tag'), textOf(input, 'property')]
      if (tag === null && property === null) throw new Error('`tag` or `property` is needed')
      const value = textOf(input, 'value')
      const found = index
        .notes()
        .filter(
          (note) =>
            (tag === null || holdsTag(note, tag)) &&
            (property === null || holdsProperty(note, property, value)),
        )
      return listed(
        `${found.length} found`,
        found.map(({ path }) => path),
      )
    },
  },
  rename_note: {
    info: {
      name: 'rename_note',
      description:
        'Renames or moves a note, Obsidian updating the links to it (it may ask the person first). Use it instead of moving the file, which breaks the links.',
      inputSchema: {
        type: 'object',
        properties: {
          note: NOTE,
          to: {
            type: 'string',
            description: 'Its new path in the vault, `Projects/Plan.md`; its extension stays.',
          },
        },
        required: ['note', 'to'],
      },
    },
    run: async (index, input) => {
      const from = noteOf(index, input, 'note')
      const asked = textOf(input, 'to')
      if (asked === null) throw new Error('`to` is needed')
      const to = withExtension(asked, extensionOf(from))
      if (to.startsWith('/') || to.split('/').includes('..'))
        throw new Error('`to` is a path in the vault')
      await index.rename(from, to)
      return `${from} is now ${to}. Obsidian updates the links to it, unless the person told it not to`
    },
  },
}

export const toolInfos = (): readonly ToolInfo[] => Object.values(TOOLS).map(({ info }) => info)

/** Calls the tool `name`; what it throws is the agent's to read. */
export async function callTool(index: NoteIndex, name: string, input: Input): Promise<ToolOutput> {
  const tool = Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined
  if (tool === undefined) return { text: `${name} is not a tool here`, isError: true }
  return { text: await tool.run(index, input), isError: false }
}
