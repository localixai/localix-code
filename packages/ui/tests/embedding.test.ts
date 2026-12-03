/**
 * The chat is embedded in other apps' pages (Localix Studio draws it beside its editor), so its
 * stylesheet styles only the chat: every rule reaches the page through `.lx-app` or one of the
 * chat's own classes. What a page that IS the chat needs (the document's box model, the body's
 * face) lives in `page.css`, which only such a host imports.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const STYLES = join(import.meta.dir, '..', 'src', 'styles')

/** The chat's own sheets, in the order `index.css` imports them. */
function ownSheets(): string[] {
  const index = readFileSync(join(STYLES, 'index.css'), 'utf8')
  return [...index.matchAll(/@import '\.\/([\w-]+\.css)'/g)].flatMap((match) =>
    match[1] ? [match[1]] : [],
  )
}

/** A selector list split at its own commas, not at those inside `:is(...)` or `:where(...)`. */
function topLevel(list: string): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const char of list) {
    if (char === '(') depth += 1
    if (char === ')') depth -= 1
    if (char === ',' && depth === 0) {
      parts.push(current)
      current = ''
    } else current += char
  }
  return [...parts, current]
}

/** Every selector of a sheet, comments dropped; keyframe steps and at-rule preludes left out. */
function selectors(css: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...text.matchAll(/([^{};]+)\{/g)]
    .map((match) => (match[1] ?? '').trim())
    .filter((prelude) => prelude !== '' && !prelude.startsWith('@'))
    .flatMap(topLevel)
    .map((selector) => selector.trim())
    .filter((selector) => !/^(from|to|\d+(\.\d+)?%)$/.test(selector))
}

/** A selector reaches only the chat when it starts at the chat's root or names a class of its own. */
const scoped = (selector: string) =>
  selector.startsWith(':where(.lx-app)') || /\.lx-[\w-]/.test(selector)

test('the embedded stylesheet styles nothing outside the chat', () => {
  const tokens = 'tokens.css'
  const loose = ownSheets()
    .filter((sheet) => sheet !== tokens)
    .flatMap((sheet) =>
      selectors(readFileSync(join(STYLES, sheet), 'utf8'))
        .filter((selector) => !scoped(selector))
        .map((selector) => `${sheet}: ${selector}`),
    )
  expect(loose).toEqual([])
})

test('the tokens only define custom properties, which style nothing by themselves', () => {
  const css = readFileSync(join(STYLES, 'tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const declarations = [...css.matchAll(/\{([^{}]*)\}/g)].flatMap((block) =>
    (block[1] ?? '')
      .split(';')
      .map((line) => line.trim())
      .filter((line) => line !== ''),
  )
  expect(declarations.filter((line) => !line.startsWith('--'))).toEqual([])
})

test('the page sheet is kept apart for a host that is the whole page', () => {
  expect(ownSheets()).not.toContain('page.css')
  expect(selectors(readFileSync(join(STYLES, 'page.css'), 'utf8'))).toContain('body')
})
