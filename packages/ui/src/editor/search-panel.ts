/**
 * The editor's find and replace, in the ui's own controls: one row to find (the field, with Match
 * Case, Whole Word and Regular Expression as toggles inside it, then previous, next and close)
 * and one to replace (the field, Replace and Replace All), each a glyph whose words are its name.
 * Two rows on any width, so a phone's narrow pane holds it as a laptop's does. Return finds the
 * next, Shift-Return the previous, Return in the replace field replaces; Escape closes.
 */
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from '@codemirror/search'
import type { EditorView, Panel, ViewUpdate } from '@codemirror/view'
import { runScopeHandlers } from '@codemirror/view'

import { FIND_ROW } from '../kit/classes.ts'

const BUTTON = FIND_ROW.button
const TOGGLE = FIND_ROW.toggle
const FIELD = FIND_ROW.field
const INPUT = FIND_ROW.input

function glyphButton(name: string, label: string, className: string, press: () => void) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = className
  button.title = label
  button.setAttribute('aria-label', label)
  const glyph = document.createElement('span')
  glyph.className = `lx-icon codicon codicon-${name}`
  glyph.setAttribute('aria-hidden', 'true')
  button.append(glyph)
  // A press keeps the caret in the field it came from.
  button.addEventListener('mousedown', (event) => event.preventDefault())
  button.addEventListener('click', press)
  return button
}

function field(label: string, value: string) {
  const input = document.createElement('input')
  input.className = INPUT
  input.placeholder = label
  input.value = value
  input.spellcheck = false
  input.setAttribute('aria-label', label)
  input.setAttribute('autocomplete', 'off')
  input.setAttribute('autocapitalize', 'off')
  const box = document.createElement('div')
  box.className = FIELD
  box.append(input)
  return { input, box }
}

/** The find panel of `view`, as `search({ createPanel })` asks for it. */
export function searchPanel(view: EditorView): Panel {
  let query = getSearchQuery(view.state)
  const find = field('Find', query.search)
  const replace = field('Replace', query.replace)
  find.input.setAttribute('main-field', 'true')
  const flags = {
    caseSensitive: query.caseSensitive,
    wholeWord: query.wholeWord,
    regexp: query.regexp,
  }
  const commit = () => {
    const next = new SearchQuery({
      search: find.input.value,
      replace: replace.input.value,
      ...flags,
    })
    if (next.eq(query)) return
    query = next
    view.dispatch({ effects: setSearchQuery.of(next) })
  }
  const toggles = (
    [
      ['caseSensitive', 'case-sensitive', 'Match Case'],
      ['wholeWord', 'whole-word', 'Whole Word'],
      ['regexp', 'regex', 'Regular Expression'],
    ] as const
  ).map(([flag, name, label]) => {
    const button = glyphButton(name, label, TOGGLE, () => {
      flags[flag] = !flags[flag]
      button.setAttribute('aria-pressed', String(flags[flag]))
      commit()
    })
    button.setAttribute('aria-pressed', String(flags[flag]))
    return { flag, button }
  })
  find.box.append(...toggles.map((each) => each.button))
  // One grid for both rows, so the two fields share their width and the replace buttons stand
  // under the find row's; the panel is as wide as a find needs, not the pane.
  const grid = document.createElement('div')
  grid.className = 'grid max-w-[34rem] grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-1'
  grid.append(
    find.box,
    glyphButton('arrow-up', 'Previous Match', BUTTON, () => findPrevious(view)),
    glyphButton('arrow-down', 'Next Match', BUTTON, () => findNext(view)),
    glyphButton('close', 'Close', BUTTON, () => closeSearchPanel(view)),
  )
  if (!view.state.readOnly) {
    grid.append(
      replace.box,
      glyphButton('replace', 'Replace', BUTTON, () => replaceNext(view)),
      glyphButton('replace-all', 'Replace All', BUTTON, () => replaceAll(view)),
    )
  }
  const dom = document.createElement('div')
  dom.className = 'border-b border-border bg-background px-2 py-1.5'
  dom.append(grid)
  for (const input of [find.input, replace.input]) input.addEventListener('input', commit)
  dom.addEventListener('keydown', (event) => {
    if (runScopeHandlers(view, event, 'search-panel')) return event.preventDefault()
    if (event.key !== 'Enter') return undefined
    event.preventDefault()
    if (event.target === replace.input) return void replaceNext(view)
    return void (event.shiftKey ? findPrevious : findNext)(view)
  })
  return {
    dom,
    top: true,
    mount: () => find.input.select(),
    update: (update: ViewUpdate) => {
      const told = getSearchQuery(update.state)
      if (told.eq(query)) return
      query = told
      find.input.value = told.search
      replace.input.value = told.replace
      for (const each of toggles) {
        flags[each.flag] = told[each.flag]
        each.button.setAttribute('aria-pressed', String(told[each.flag]))
      }
    },
  }
}
