/**
 * How the editor looks, from the ui's tokens alone, so it follows the page's theme in light and
 * dark: the code font, the ground the pane already has, the gutter in the faint text colour, the
 * selection and the current line in the veils, the find panel as the ui's fields, and the code
 * hues the highlighter paints elsewhere (`--lx-code-*`), mapped from the language's tags as the
 * desktop's editor maps them.
 */
import { HighlightStyle } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

export const HUES = HighlightStyle.define([
  {
    tag: [
      tags.keyword,
      tags.modifier,
      tags.operatorKeyword,
      tags.controlKeyword,
      tags.definitionKeyword,
      tags.moduleKeyword,
    ],
    color: 'var(--lx-code-keyword)',
  },
  {
    tag: [tags.string, tags.special(tags.string), tags.character, tags.regexp, tags.escape],
    color: 'var(--lx-code-string)',
  },
  { tag: [tags.comment, tags.meta, tags.processingInstruction], color: 'var(--lx-code-comment)' },
  {
    tag: [tags.number, tags.bool, tags.null, tags.atom, tags.unit, tags.color],
    color: 'var(--lx-code-number)',
  },
  {
    tag: [
      tags.constant(tags.name),
      tags.standard(tags.name),
      tags.propertyName,
      tags.attributeName,
    ],
    color: 'var(--lx-code-literal)',
  },
  {
    tag: [
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
      tags.macroName,
      tags.labelName,
    ],
    color: 'var(--lx-code-function)',
  },
  {
    tag: [tags.typeName, tags.className, tags.namespace, tags.self, tags.annotation],
    color: 'var(--lx-code-type)',
  },
  { tag: [tags.tagName, tags.inserted], color: 'var(--lx-code-tag)' },
  { tag: [tags.invalid, tags.deleted], color: 'var(--lx-error)' },
  { tag: [tags.heading, tags.strong], fontWeight: '600' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.link, tags.url], color: 'var(--lx-code-literal)', textDecoration: 'underline' },
])

export const EDITOR_THEME = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--lx-fg)',
    backgroundColor: 'transparent',
    fontSize: 'var(--lx-editor-size, 13px)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--lx-mono)',
    lineHeight: '1.55',
    overscrollBehavior: 'contain',
  },
  '.cm-content': { padding: '8px 0 40vh', caretColor: 'var(--lx-fg)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--lx-fg)' },
  // The pane's own ground; on the window's glass there is none, and the code is cut at the numbers
  // instead (`under-numbers.ts`).
  '.cm-gutters': {
    backgroundColor: 'var(--background)',
    color: 'var(--lx-fg-faint)',
    border: 'none',
    paddingLeft: '4px',
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 12px 0 8px', minWidth: '3ch' },
  '.cm-activeLine': { backgroundColor: 'var(--lx-veil-1)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--lx-fg-soft)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
    { backgroundColor: 'var(--lx-selection)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--lx-veil-3)' },
  '&.cm-focused .cm-matchingBracket': {
    backgroundColor: 'var(--lx-veil-3)',
    outline: '1px solid var(--lx-line-strong)',
  },
  '.cm-searchMatch': { backgroundColor: 'var(--lx-match)' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--lx-match-current)' },
  '.cm-panels': {
    backgroundColor: 'var(--lx-bg)',
    color: 'var(--lx-fg)',
  },
  '.cm-panels.cm-panels-top': { borderBottom: 'none' },
})

/** The go-to-line panel's words in the ui's title case, as every control's are; find and replace
 * draw their own (`search-panel.ts`). */
export const EDITOR_PHRASES = EditorState.phrases.of({ 'Go to line': 'Go to Line', go: 'Go' })
