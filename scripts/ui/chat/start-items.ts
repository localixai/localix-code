//! The rows of a new chat's start page, pure: only those that apply, in their order. Ask About the
//! editor's file (its chip into the composer), Review the project's uncommitted changes (their
//! chip into the composer, and a request typed after what is there), Add Context… (types `@`),
//! Commands (types `/`) and Chat History (the window's menu of the project's chats).

/** What Review N Changes types into the composer beside the changes' chip. */
export const reviewRequest = 'Review these changes.'

/** A row of the start page: what it does, its glyph, its words and the mark it types, if any. */
export interface StartItem {
  readonly id: 'ask' | 'review' | 'context' | 'commands' | 'history'
  readonly icon: string
  readonly label: string
  readonly keys: string
}

/** What the start page knows: the editor's file, when one is open, and how many files changed. */
export interface StartFacts {
  readonly editor: { readonly name?: string | null } | null | undefined
  readonly changes: number
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

/** The rows for the editor's file (`{name}` or null) and the count of changed files. */
export function startItems({ editor, changes }: StartFacts): StartItem[] {
  const rows: StartItem[] = []
  if (editor?.name) rows.push({ id: 'ask', icon: 'chat', label: `Ask About ${editor.name}`, keys: '' })
  if (changes > 0) rows.push({ id: 'review', icon: 'diff', label: `Review ${plural(changes, 'Change')}`, keys: '' })
  rows.push(
    { id: 'context', icon: 'at', label: 'Add Context…', keys: '@' },
    { id: 'commands', icon: 'slash', label: 'Commands', keys: '/' },
    { id: 'history', icon: 'clock', label: 'Chat History', keys: '' },
  )
  return rows
}
