/**
 * The sheets' `:has()` rules stay cheap to keep up while a person types: a rule whose subject is
 * any child (`> :not(…)`, `> *`) of an element matched by `:has()` makes the engine restyle whole
 * subtrees on every change of the page, a key in the composer included (TERM-152: ~18 ms a key
 * each, on a phone). Such a state is a data attribute set by the element that causes it instead.
 */
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'

const dirs = ['../src/styles/', '../../ui-kit/src/styles/']

/** Every selector of every rule in the sheets, with its file. */
function selectors(): { file: string; selector: string }[] {
  const out: { file: string; selector: string }[] = []
  for (const dir of dirs) {
    const base = new URL(dir, import.meta.url)
    for (const name of readdirSync(base).filter((n) => n.endsWith('.css'))) {
      const text = readFileSync(new URL(name, base), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      for (const match of text.matchAll(/([^{}]+)\{/g)) {
        const selector = (match[1] ?? '').trim()
        if (!selector.startsWith('@')) out.push({ file: name, selector })
      }
    }
  }
  return out
}

test('no :has() rule restyles every child of the element it matches', () => {
  const wide = selectors().filter(({ selector }) =>
    selector
      .split(',')
      .some((one) => /:has\(.*\)\s*>\s*(:not\(|\*)/.test(one.replace(/\s+/g, ' '))),
  )
  expect(wide).toEqual([])
})
