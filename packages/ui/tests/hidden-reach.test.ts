/**
 * What the sheets hide or clip never takes a control out of reach (docs/ui.md, "The keyboard
 * reaches everything" and a finger's 44): read from the source, the drawn page being held to it in
 * the catalogue (`focus.e2e.test.ts`, `field-touch.e2e.test.ts`).
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const sheet = (name: string) =>
  readFileSync(new URL(`../src/styles/${name}`, import.meta.url), 'utf8')

test('under a mouse a session’s "…" is hidden by opacity, so Tab can come to it', () => {
  const home = sheet('home.css')
  const mouse = home.slice(home.indexOf('@media (hover: hover) and (pointer: fine)'))
  expect(mouse).toMatch(/\.lx-session-row \.lx-row-menu \{\s*visibility: inherit;/)
  expect(mouse).toMatch(/\.lx-row-menu:not\(\[aria-expanded='true'\]\) \{\s*opacity: 0;/)
})

test('Send clips its arrow inside itself, never its own reach under a finger', () => {
  const composer = sheet('composer.css')
  const rule = (name: string) =>
    new RegExp(`\\n\\.${name} \\{([^}]*)\\}`).exec(composer)?.[1] ?? 'no rule'
  expect(rule('lx-send')).not.toContain('overflow')
  expect(rule('lx-send-face')).toContain('overflow: hidden')
})
