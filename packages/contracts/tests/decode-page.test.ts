/**
 * Page and element refs at the edge: a page names its live target and load, an element carries its
 * evidence, and evidence over its limits is refused so a page cannot grow a prompt.
 */
import { describe, expect, test } from 'bun:test'

import { ELEMENT_LIMITS, decodeIntent } from '../src/index.ts'

const seen = { target: { kind: 'internal', id: '7' }, url: 'http://a/b', label: 'B', epoch: 'e1' }
const element = {
  role: 'button',
  name: 'Save',
  selector: '#save',
  text: 'Save',
  html: '<button id="save">Save</button>',
  box: { x: 1, y: 2, width: 3, height: 4 },
  viewport: { width: 900, height: 560 },
}
const comment = (over: Record<string, unknown> = {}, evidence: Record<string, unknown> = {}) => ({
  kind: 'element',
  id: 'c1',
  page: seen,
  note: 'Make it primary',
  element: { ...element, ...evidence },
  label: 'Save',
  ...over,
})
const prompt = (ref: unknown) =>
  decodeIntent({ type: 'prompt', session: 's1', key: 'k', parts: [{ kind: 'ref', ref }] })

describe('a page ref', () => {
  test('takes a window page and a Chrome tab as its target, or none', () => {
    for (const target of [seen.target, { kind: 'chrome', tab: 4 }, null]) {
      const ref = { kind: 'page', ...seen, target }
      expect(prompt(ref)).toMatchObject({ parts: [{ ref }] })
    }
  })

  test('takes a null load and refuses a target of another kind or a page without its address', () => {
    expect(prompt({ kind: 'page', ...seen, epoch: null })).not.toBeNull()
    expect(prompt({ kind: 'page', ...seen, target: { kind: 'tab', id: 1 } })).toBeNull()
    expect(prompt({ kind: 'page', ...seen, url: undefined })).toBeNull()
  })

  test('refuses non-web URL schemes on page and element refs', () => {
    for (const url of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'vscode://evil',
      'smb://host/s',
    ]) {
      expect(prompt({ kind: 'page', ...seen, url })).toBeNull()
      expect(prompt(comment({ page: { ...seen, url } }))).toBeNull()
    }
  })
})

describe('an element ref', () => {
  test('takes a note with its evidence and drops fields it does not have', () => {
    expect(prompt(comment())).toMatchObject({ parts: [{ ref: comment() }] })
    const extra = prompt(comment({ extra: 1 }, { source: 'a.ts' })) as unknown as {
      parts: { ref: Record<string, unknown> & { element: Record<string, unknown> } }[]
    }
    expect(extra.parts[0]?.ref['extra']).toBeUndefined()
    expect(extra.parts[0]?.ref.element['source']).toBeUndefined()
  })

  test('takes a missing selector as null', () => {
    expect(prompt(comment({}, { selector: null }))).not.toBeNull()
  })

  test('takes evidence at its limits and refuses it one character over', () => {
    const at: Record<string, number> = {
      text: ELEMENT_LIMITS.text,
      html: ELEMENT_LIMITS.html,
      name: ELEMENT_LIMITS.name,
      selector: ELEMENT_LIMITS.selector,
    }
    for (const [key, most] of Object.entries(at)) {
      expect(prompt(comment({}, { [key]: 'x'.repeat(most) }))).not.toBeNull()
      expect(prompt(comment({}, { [key]: 'x'.repeat(most + 1) }))).toBeNull()
    }
    expect(prompt(comment({ note: 'n'.repeat(ELEMENT_LIMITS.note) }))).not.toBeNull()
    expect(prompt(comment({ note: 'n'.repeat(ELEMENT_LIMITS.note + 1) }))).toBeNull()
  })

  test('refuses a role over its limit, a box that is not numbers and a missing viewport', () => {
    expect(prompt(comment({}, { role: 'r'.repeat(ELEMENT_LIMITS.name + 1) }))).toBeNull()
    expect(prompt(comment({}, { box: { x: 'a', y: 0, width: 1, height: 1 } }))).toBeNull()
    expect(prompt(comment({}, { viewport: undefined }))).toBeNull()
  })

  test('refuses a note without its page', () => {
    expect(prompt(comment({ page: undefined }))).toBeNull()
  })
})
