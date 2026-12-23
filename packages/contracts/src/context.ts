/**
 * Context: what the person attaches to a prompt and how the composer names it. A chip holds a
 * `ContextRef`, which says what it points at and is cheap to keep; the host turns each one into
 * content (`PromptPart`) only when the prompt is sent, so a selection or the problems are read as
 * they are then. `Suggestion` is one row of the `@` list, `ActiveEditor` the editor the composer
 * offers as implicit context, `LinkHit` a path in the transcript the host found on disk.
 */

/** 1-based, inclusive. */
export interface Lines {
  readonly start: number
  readonly end: number
}

export const CONTEXT_KINDS = [
  'file',
  'folder',
  'selection',
  'symbol',
  'problems',
  'terminal',
  'changes',
  'commit',
  'branch',
  'session',
  'issue',
  'pull',
  'page',
  'element',
  'card',
  'view',
] as const
export type ContextKind = (typeof CONTEXT_KINDS)[number]

export const CHANGE_SCOPES = ['working', 'staged'] as const
export type ChangeScope = (typeof CHANGE_SCOPES)[number]

/** A live page a ref points at: a page document of the window by its id, or a Chrome tab. */
export type PageTarget =
  | { readonly kind: 'internal'; readonly id: string }
  | { readonly kind: 'chrome'; readonly tab: number }

/** A page as the person saw it: where it lives, its address and title, and the document it was
 *  (a load's id, so a page gone on to another is told apart); null where that is not known. */
export interface PageSeen {
  readonly target: PageTarget | null
  readonly url: string
  readonly label: string
  readonly epoch: string | null
}

/** The most a note on an element holds, its element's text and its markup, in characters. */
export const ELEMENT_LIMITS = {
  note: 2000,
  text: 300,
  html: 1000,
  name: 200,
  selector: 500,
} as const

/**
 * An element of a page as it was when the person picked it: its role and accessible name, a CSS
 * selector that found it then (a hint, not its identity), its text and its markup cut to their
 * limits with secrets left out, and its box in the page's viewport.
 */
export interface ElementEvidence {
  readonly role: string
  readonly name: string
  readonly selector: string | null
  readonly text: string
  readonly html: string
  readonly box: {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
  }
  readonly viewport: { readonly width: number; readonly height: number }
}

/**
 * What a chip points at. Paths are absolute. `selection` is read from the open document at send
 * (it may be unsaved); `problems` with a null path are the whole workspace's; `terminal` is the
 * named terminal's last command and its output; `changes` is one repository's diff; `commit` one
 * commit's message and patch; `branch` what the current branch changed since it left `base`;
 * `session` another chat's transcript; `issue` and `pull` a GitHub issue or pull request of
 * `repo` (`owner/name`), read with the editor's GitHub sign-in; `page` a web page, a page of the
 * window or a tab of the browser the chat sits beside, told as its handle (address, title, whether
 * it is still open and what an agent may do with it), its text read only on an agent's ask;
 * `element` the person's note on one element of a page, its evidence taken as it was picked;
 * `card` a card of the chat's project's board by its id, read at send (its column, note and
 * history); `view` a screen of the app the chat is part of, by an address only that app reads (a
 * trader, a bot, an order book), its text taken from the app at send. `label` is what the chip says.
 */
export type ContextRef =
  | { readonly kind: 'file'; readonly path: string; readonly lines: Lines | null }
  | { readonly kind: 'folder'; readonly path: string }
  | { readonly kind: 'selection'; readonly path: string; readonly lines: Lines }
  | {
      readonly kind: 'symbol'
      readonly path: string
      readonly lines: Lines
      readonly name: string
      readonly symbol: SymbolKind
    }
  | { readonly kind: 'problems'; readonly path: string | null }
  | { readonly kind: 'terminal'; readonly terminal: string }
  | { readonly kind: 'changes'; readonly folder: string; readonly scope: ChangeScope }
  | {
      readonly kind: 'commit'
      readonly folder: string
      readonly hash: string
      readonly label: string
    }
  | {
      readonly kind: 'branch'
      readonly folder: string
      readonly base: string
      readonly label: string
    }
  | { readonly kind: 'session'; readonly session: string; readonly label: string }
  | {
      readonly kind: 'issue'
      readonly repo: string
      readonly number: number
      readonly label: string
    }
  | {
      readonly kind: 'pull'
      readonly repo: string
      readonly number: number
      readonly label: string
    }
  | ({ readonly kind: 'page' } & PageSeen)
  | {
      readonly kind: 'element'
      /** Its own id: two notes on one element stay two chips. */
      readonly id: string
      readonly page: PageSeen
      /** What the person says of it. */
      readonly note: string
      readonly element: ElementEvidence
      readonly label: string
    }
  | { readonly kind: 'card'; readonly card: string; readonly label: string }
  | { readonly kind: 'view'; readonly at: string; readonly label: string }

/** A web page's chip: the page in front, or one picked from the `@` list's pages. */
export type PageRef = Extract<ContextRef, { readonly kind: 'page' }>

export const SYMBOL_KINDS = [
  'class',
  'interface',
  'function',
  'method',
  'variable',
  'constant',
  'type',
  'module',
  'other',
] as const
export type SymbolKind = (typeof SYMBOL_KINDS)[number]

/** One part of what the page sends: typed text, a chip, or a pasted or picked image. */
export type DraftPart =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'ref'; readonly ref: ContextRef }
  | {
      readonly kind: 'image'
      readonly mime: string
      /** Base64, without a `data:` prefix. */
      readonly data: string
      readonly name: string | null
    }

export const SUGGESTION_GROUPS = [
  'kinds',
  'editors',
  'context',
  'files',
  'folders',
  'symbols',
  'git',
  'sessions',
  'github',
] as const
/** Where a row sits in the `@` list: the host orders the rows, the page keeps its order. */
export type SuggestionGroup = (typeof SUGGESTION_GROUPS)[number]

export const SUGGESTION_ICONS = [
  'file',
  'folder',
  'symbol',
  'selection',
  'problems',
  'terminal',
  'changes',
  'commit',
  'branch',
  'session',
  'issue',
  'pull',
  'github',
  'git',
  'editors',
  'card',
  'page',
] as const
/** The codicon a row (and a chip of its ref) is drawn with, when not a file of the icon theme. */
export type SuggestionIcon = (typeof SUGGESTION_ICONS)[number]

/**
 * One row of the `@` list. `ref`: what accepting it attaches (null for a row that only leads
 * somewhere, "Git" or "Terminals"); `scope`: the level it opens (→ or Enter on a row without a
 * ref; → on a folder), asked for again with `mentions` and that scope; a row may have both.
 */
export interface Suggestion {
  readonly ref: ContextRef | null
  readonly scope: string | null
  readonly label: string
  /** Dimmed beside the label: the folder, the count of problems, the last command. */
  readonly detail: string
  readonly group: SuggestionGroup
  readonly icon: SuggestionIcon
}

/** One step of the path to the level the `@` list shows: "Git › Commits"; scope null is the top. */
export interface Crumb {
  readonly scope: string | null
  readonly label: string
}

/** The focused text editor, offered as implicit context; `selection` null when nothing is selected. */
export interface ActiveEditor {
  readonly path: string
  readonly label: string
  readonly language: string
  readonly selection: Lines | null
}

/**
 * The browser tab the chat sits beside, offered as implicit context the way an editor's file is:
 * its id in the browser, its address and its title.
 */
export interface ActivePage {
  readonly tab: number
  readonly url: string
  readonly title: string
}

/** A path written in the transcript, as the host found it: `path` null when it is no file here. */
export interface LinkHit {
  readonly text: string
  readonly path: string | null
  readonly lines: Lines | null
  readonly folder: boolean
}

/**
 * The editor's file icon theme as a page needs it to draw the same icons the explorer does: the
 * fonts it uses (as webview URIs), each icon definition (a glyph of a font, or an image), and the
 * lookups from a file's name, extension or language to a definition. Null when the theme has no
 * icons a page can load. The page picks: exact name, then the longest extension, then the
 * language, then the default file or folder icon.
 */
export interface FileIconTheme {
  readonly fonts: readonly {
    readonly id: string
    readonly src: string
    readonly format: string
    readonly weight: string
    readonly style: string
  }[]
  readonly icons: Readonly<Record<string, FileIconDef>>
  readonly file: string | null
  readonly folder: string | null
  readonly folderOpen: string | null
  readonly names: Readonly<Record<string, string>>
  readonly extensions: Readonly<Record<string, string>>
  readonly languages: Readonly<Record<string, string>>
  readonly folderNames: Readonly<Record<string, string>>
}

/** One icon: a font glyph with its colour and size, or an image by webview URI. */
export type FileIconDef =
  | {
      readonly kind: 'glyph'
      readonly font: string
      readonly char: string
      readonly color: string | null
      readonly size: string | null
    }
  | { readonly kind: 'image'; readonly src: string }
