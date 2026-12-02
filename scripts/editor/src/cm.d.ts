//! The editor's one global, `CM`: what the core puts there for the page and for each language's
//! script, which takes the shared packages from it instead of carrying a second copy.
import type { Language } from '@codemirror/language'
import type * as autocomplete from '@codemirror/autocomplete'
import type * as commands from '@codemirror/commands'
import type * as search from '@codemirror/search'
import type * as dom from '@localix-ai/flowdown/dom'
import type * as html from '@localix-ai/flowdown/html'
import type * as highlight from '@localix-ai/flowdown/highlight'

/** The packages the core shares, by name, and the two a language shares with the ones nested in it. */
export interface Packages {
  '@codemirror/state': typeof import('@codemirror/state')
  '@codemirror/view': typeof import('@codemirror/view')
  '@codemirror/language': typeof import('@codemirror/language')
  '@lezer/common': typeof import('@lezer/common')
  '@lezer/lr': typeof import('@lezer/lr')
  '@lezer/highlight': typeof import('@lezer/highlight')
  '@codemirror/lang-javascript'?: Pick<typeof import('@codemirror/lang-javascript'),
    'javascriptLanguage' | 'typescriptLanguage' | 'jsxLanguage' | 'tsxLanguage'>
  '@codemirror/lang-css'?: Pick<typeof import('@codemirror/lang-css'), 'cssLanguage'>
}

/** What draws a Markdown file as a document to read, and its stylesheet. */
export interface Preview {
  mount: typeof dom.mount
  html: typeof html.html
  highlight: typeof highlight.highlight
  sheet: string
}

export interface Editor {
  pkg: Packages
  commands: Pick<typeof commands, 'defaultKeymap' | 'history' | 'historyKeymap' | 'indentWithTab' | 'undoDepth' | 'redoDepth'>
  search: Pick<typeof search, 'search' | 'searchKeymap' | 'highlightSelectionMatches' | 'openSearchPanel' | 'gotoLine'>
  close: Pick<typeof autocomplete, 'closeBrackets' | 'closeBracketsKeymap'>
  /** Each language's grammar by the name the page asks for it. */
  langs: Record<string, Language>
  preview?: Preview
}

declare global {
  // The core sets it before any language's script or the page runs.
  var CM: Editor
  /** A document's text, as the editor holds it. */
  type Doc = import('@codemirror/state').Text
  /** A key the editor binds, and what it runs. */
  type EditorKey = import('@codemirror/view').KeyBinding
  /** A Markdown file drawn as a document to read. */
  type Drawn = dom.Mounted
  /** What draws a picture of a document drawn to read. */
  type DrawnPicture = NonNullable<dom.ViewComponents['img']>
}
