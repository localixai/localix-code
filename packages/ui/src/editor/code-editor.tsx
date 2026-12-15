/**
 * A file's text to edit, the desktop's editor in a page: line numbers, the language's colours
 * in the theme's code hues, the file's own indent, brackets closed and matched, find and replace
 * (⌘F), undo, and ⌘S to save. The text is the draft's: what is typed goes up through `type`, and
 * a text that changes from outside (a reload, the disk followed) is applied as the one stretch
 * that differs, so the cursor and the undo history stay. Lines asked from outside (`go-to.ts`)
 * are selected and scrolled to. Each file is its own editor: the caller keys it by path.
 */
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import {
  bracketMatching,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import type { Extension } from '@codemirror/state'
import type { Lines } from '@localix-code/contracts'
import { Compartment, EditorState, Prec } from '@codemirror/state'
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view'
import { spliceOf } from '@localix-code/view/draft'
import { indentOf, languageOf, wraps } from '@localix-code/view/language'
import { useEffect, useRef } from 'react'

import { cn } from '../kit/cn.ts'
import { pageDark, preferences, watchPreferences } from '../lib/preferences.ts'
import type { GoTo } from './go-to.ts'
import { shown, useGoTo } from './go-to.ts'
import { linesOf, selected } from './selection.ts'
import { EDITOR_PHRASES, EDITOR_THEME, HUES } from './editor-theme.ts'
import { loadLanguage } from './languages.ts'
import { searchPanel } from './search-panel.ts'

export interface CodeEditorProps {
  /** The file's path in the project: its name tells the language and whether lines wrap. */
  readonly path: string
  readonly text: string
  readonly type: (text: string) => void
  readonly save: () => void
  readonly className?: string
}

const DARK = '(prefers-color-scheme: dark)'

/** What the editor of one file is made with: what a person expects of a code editor, the
 * file's indent and wrapping, and the slots its language and its light or dark are put in. */
function extensionsFor(
  name: string,
  unit: string,
  slots: { readonly grammar: Compartment; readonly scheme: Compartment; readonly dark: boolean },
  on: {
    readonly save: () => void
    readonly type: (text: string) => void
    readonly select: (lines: Lines | null) => void
  },
): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    rectangularSelection(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    search({ top: true, createPanel: searchPanel }),
    syntaxHighlighting(HUES),
    slots.grammar.of([]),
    wraps(name) ? EditorView.lineWrapping : [],
    indentUnit.of(unit),
    EditorState.tabSize.of(unit === '\t' ? 4 : unit.length),
    EDITOR_THEME,
    EDITOR_PHRASES,
    slots.scheme.of(EditorView.darkTheme.of(slots.dark)),
    EditorView.contentAttributes.of({ 'aria-label': name, spellcheck: 'false' }),
    Prec.highest(keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => (on.save(), true) }])),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      indentWithTab,
    ]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) on.type(update.state.doc.toString())
      if (update.selectionSet || update.docChanged) {
        const { from, to } = update.state.selection.main
        on.select(linesOf(from, to, (at) => update.state.doc.lineAt(at)))
      }
    }),
  ]
}

export function CodeEditor(props: CodeEditorProps) {
  const { path, text } = props
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  // The handlers of the last draw, read when a key is pressed: the view is made once.
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    const parent = host.current
    if (parent === null) return () => undefined
    // The editor is made once per file, from the text it has then; later text is followed below.
    const { text: first } = latest.current
    const name = path.split('/').at(-1) ?? path
    const language = languageOf(name, first)
    const grammar = new Compartment()
    const scheme = new Compartment()
    // Dark as the page is: the person's Appearance, or the system's under System.
    const system = matchMedia(DARK)
    const dark = () => pageDark(preferences(), system.matches)
    const extensions = extensionsFor(
      name,
      indentOf(first, language),
      { grammar, scheme, dark: dark() },
      {
        save: () => latest.current.save(),
        type: (next) => latest.current.type(next),
        select: (lines) => selected(path, lines),
      },
    )
    const made = new EditorView({ parent, state: EditorState.create({ doc: first, extensions }) })
    view.current = made
    let live = true
    void loadLanguage(language).then((extension) => {
      if (live) made.dispatch({ effects: grammar.reconfigure(extension) })
    })
    const follow = () =>
      made.dispatch({ effects: scheme.reconfigure(EditorView.darkTheme.of(dark())) })
    system.addEventListener('change', follow)
    const unwatch = watchPreferences(follow)
    return () => {
      live = false
      system.removeEventListener('change', follow)
      unwatch()
      made.destroy()
      view.current = null
      // An editor that is gone selects nothing: the chat is told of the file alone, or of none.
      selected(path, null)
    }
  }, [path])
  useEffect(() => {
    const made = view.current
    if (made === null) return
    const now = made.state.doc.toString()
    if (now !== text) made.dispatch({ changes: spliceOf(now, text) })
  }, [text])
  useShowLines(view, useGoTo(path))
  return <div ref={host} className={cn('lx-code-editor h-full min-h-0', props.className)} />
}

/** The lines asked for this file selected and scrolled to the middle, once the editor is made. */
function useShowLines(view: { readonly current: EditorView | null }, ask: GoTo | null): void {
  useEffect(() => {
    const made = view.current
    if (made === null || ask === null) return
    const { doc } = made.state
    const line = (at: number) => doc.line(Math.min(Math.max(at, 1), doc.lines))
    const from = line(ask.lines.start).from
    made.dispatch({
      selection: { anchor: from, head: line(ask.lines.end).to },
      effects: EditorView.scrollIntoView(from, { y: 'center' }),
    })
    shown(ask)
  }, [view, ask])
}
