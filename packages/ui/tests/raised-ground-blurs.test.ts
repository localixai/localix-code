/**
 * A surface drawn on the raised ground (`--lx-popover-bg`, `--lx-suggest-bg`) blurs what is
 * behind it (`--lx-popover-backdrop`): in a window with glass that ground is a see-through tone,
 * and without the blur the conversation's words show through a menu's rows. The host sets the
 * blur to `none` where a person asked for less (solid, Reduce Transparency), so the declaration
 * is always safe to have.
 */
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const STYLES = join(import.meta.dir, '..', 'src', 'styles')
const GROUND = /background:\s*var\(--lx-(?:popover|suggest)-bg\)/
const BLUR = /(?<!-webkit-)backdrop-filter:\s*var\(--lx-popover-backdrop/

function sheets(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sheets(path)
    return path.endsWith('.css') ? [path] : []
  })
}

/** Each rule's selector and body, for rules not nested in another. */
function rules(css: string): { readonly selector: string; readonly body: string }[] {
  const found: { selector: string; body: string }[] = []
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    found.push({ selector: (match[1] ?? '').trim(), body: match[2] ?? '' })
  }
  return found
}

test('every surface on the raised ground blurs what is behind it', () => {
  const bare = sheets(STYLES).flatMap((path) =>
    rules(readFileSync(path, 'utf8'))
      .filter((rule) => GROUND.test(rule.body) && !BLUR.test(rule.body))
      .map((rule) => `${relative(STYLES, path)}: ${rule.selector.split('\n').at(-1)}`),
  )
  expect(bare).toEqual([])
})
