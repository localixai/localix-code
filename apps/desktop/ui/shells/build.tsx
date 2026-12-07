//! Render the stable WebView shells before their native adapters run in the browser.
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { Strip } from './strip'
import { Settings } from './settings'
import { Editor } from './editor'
import { Store } from './store'
import { Find } from './find'

/** Writes `contents` at `path`, or, checking, fails where what is there differs. */
export type Emit = (path: string, contents: string) => Promise<void>

const pages: readonly (readonly [string, () => React.JSX.Element, string])[] = [
  ['strip', Strip, 'browser/strip.html'],
  ['settings', Settings, 'browser/settings.html'],
  ['editor', Editor, 'editor/page.html'],
  ['store', Store, 'catalog/page.html'],
]

/** The script between a page's `<script>` and `</script>`. */
const scriptOf = (page: string): string => page.split('<script>')[1]?.split('</script>')[0] ?? ''

export async function shells(
  source: string, emit: Emit, { settings, strip }: { settings: string; strip: string },
  pageScript: (path: string) => Promise<string> | string,
) {
  for (const [name, Component, path] of pages) {
    const template = await Bun.file(join(import.meta.dir, `${name}.template.html`)).text()
    const markup = renderToStaticMarkup(<Component />).replace('<template id="find-row"></template>', '<!--FIND_ROW-->')
    const page = template.replace('<!--REACT_SHELL-->', () => markup)
    await emit(join(source, path), page)
    if (name === 'strip') {
      let script = scriptOf(page).replace('/*STRIP_REACT*/', () => strip)
      await emit(join(source, 'browser/strip.bundle.js'), strip)
      const helpers: readonly (readonly [string, string])[] = [
        ['RESIZE_HANDLES', 'browser/resize.js'], ['ACROSS_JS', 'page/across.js'],
        ['REVEAL_JS', 'page/reveal.js'],
        ['TREE_JS', 'browser/tree.js'], ['TREE_ROWS_JS', 'browser/tree_rows.js'],
        ['TREE_KEYS_JS', 'browser/tree_keys.js'], ['TREE_CARRY_JS', 'browser/tree_carry.js'],
        ['FIND_ROW_JS', 'page/find.js'], ['PAGE_FIND_JS', 'browser/page_find.js'],
      ]
      for (const [token, file] of helpers) {
        const helper = await pageScript(file)
        script = script.replace(`/*${token}*/`, () => helper)
      }
      await emit(join(source, 'browser/strip.sha384'), createHash('sha384').update(script).digest('base64'))
    }
    if (name === 'settings') {
      const reveal = await pageScript('page/reveal.js')
      const script = scriptOf(page).replace('/*SETTINGS_REACT*/', () => settings)
        .replace('/*REVEAL_JS*/', () => reveal)
      await emit(join(source, 'browser/settings.bundle.js'), settings)
      await emit(join(source, 'browser/settings.sha384'), createHash('sha384').update(script).digest('base64'))
    }
  }
  await emit(join(source, 'page/find.html'), `${renderToStaticMarkup(<Find />)}\n`)
}
