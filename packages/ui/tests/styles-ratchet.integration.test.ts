/**
 * The layout ratchet (`scripts/check-styles.ts`, docs/client-architecture.md, TERM-119): a sheet
 * of the shared stack that is new starts at zero, so a raw px space, a width media query or a
 * literal `z-index` in it fails the workspace's check, while what the rules allow (tokens, a 1px
 * line, a query on input) passes. A size kept under a sheet's own name fails too. A host's sheet that restyles a ui class, or an app's component
 * that writes a ui control's class by hand, fails too: what the catalogue shows is what every
 * product draws. Each probe is put in place for one run of the check and taken out.
 */
import { expect, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dir, '../../..')

/** The check's exit code and words with `text` as a new file at `place` (a sheet of the ui by
 *  default), for one run. */
function checked(
  text: string,
  place = `packages/ui/src/styles/ratchet-probe-${process.pid}.css`,
): { code: number; said: string } {
  const sheet = join(ROOT, place)
  writeFileSync(sheet, text)
  try {
    const ran = Bun.spawnSync(['bun', 'scripts/check-styles.ts'], { cwd: ROOT })
    return {
      code: ran.exitCode,
      said: new TextDecoder().decode(ran.stdout) + new TextDecoder().decode(ran.stderr),
    }
  } finally {
    rmSync(sheet, { force: true })
  }
}

test('a new sheet with a raw space (even 1px), a width query and a literal layer fails', () => {
  const { code, said } = checked(
    '.a { padding: 8px 12px; margin: 1px; z-index: 40 }\n@media (max-width: 600px) { .a { gap: 4px } }\n',
  )
  expect(code).toBe(1)
  expect(said).toContain('raw-px: packages/ui/src/styles/ratchet-probe-')
  expect(said).toContain('has 4, the baseline allows 0')
  expect(said).toContain('width-media: packages/ui/src/styles/ratchet-probe-')
  expect(said).toContain('z-index: packages/ui/src/styles/ratchet-probe-')
})

test('a new sheet on the tokens passes', () => {
  const { code, said } = checked(
    '/* padding: 8px in a comment */\n.a { padding: var(--lx-space-2); margin: 0; border: 1px solid var(--lx-line); z-index: var(--lx-z-popover) }\n.rule { height: 1px }\n@media (hover: hover) { .a:hover { color: var(--lx-fg) } }\n',
  )
  expect(said).toContain('check-styles ok')
  expect(code).toBe(0)
})

test('a sheet that keeps sizes of its own under its own names fails; one that names tokens passes', () => {
  const own = checked('.a { --a-8: 8px; --a-line: calc(1em + 3px); gap: var(--a-8) }\n')
  expect(own.code).toBe(1)
  expect(own.said).toContain('own-scale: packages/ui/src/styles/ratchet-probe-')
  expect(own.said).toContain('has 2, the baseline allows 0')
  const named = checked(
    '.a { --a-gap: var(--lx-space-3); --a-ring: inset 0 0 0 1px var(--lx-line); --a-end: 0px; gap: var(--a-gap) }\n',
  )
  expect(named.said).toContain('check-styles ok')
})

test('a host sheet that restyles a ui class fails; one that sets tokens passes', () => {
  const place = `apps/web/src/ratchet-probe-${process.pid}.css`
  const restyled = checked('.page > .lx-button { padding: var(--lx-space-2) }\n', place)
  expect(restyled.code).toBe(1)
  expect(restyled.said).toContain('ui-restyle: apps/web/src/ratchet-probe-')
  const tokens = checked(
    ':root { --lx-fg: var(--lx-ink) }\n.page { gap: var(--lx-space-2) }\n',
    place,
  )
  expect(tokens.said).toContain('check-styles ok')
})

test('an app writing a ui control by hand fails; a page root and a field pass', () => {
  const place = `apps/web/src/ratchet-probe-${process.pid}.tsx`
  const copied = checked(
    'export const A = () => <button className="lx-button lx-button-quiet">Go</button>\n',
    place,
  )
  expect(copied.code).toBe(1)
  expect(copied.said).toContain('ui-markup: apps/web/src/ratchet-probe-')
  const open = checked(
    'export const B = () => <div className="lx-ground lx-viewport"><input className="lx-input" /></div>\n',
    place,
  )
  expect(open.said).toContain('check-styles ok')
})
