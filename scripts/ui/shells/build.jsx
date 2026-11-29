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

export async function shells(source, emit, { settings, strip }) {
  for (const [name, Component, path] of [
    ['strip', Strip, 'browser/strip.html'],
    ['settings', Settings, 'browser/settings.html'],
    ['editor', Editor, 'editor/page.html'],
    ['store', Store, 'catalog/page.html'],
  ]) {
    const template = await Bun.file(join(import.meta.dir, `${name}.template.html`)).text()
    const markup = renderToStaticMarkup(<Component />).replace('<template id="find-row"></template>', '<!--FIND_ROW-->')
    const page = template.replace('<!--REACT_SHELL-->', () => markup)
    await emit(join(source, path), page)
    if (name === 'strip') {
      let script = page.split('<script>')[1].split('</script>')[0].replace('/*STRIP_REACT*/', () => strip)
      await emit(join(source, 'browser/strip.bundle.js'), strip)
      for (const [token, file] of [
        ['RESIZE_HANDLES', 'browser/resize.js'], ['ACROSS_JS', 'page/across.js'],
        ['DIALOG_JS', 'browser/dialog.js'], ['TREE_JS', 'browser/tree.js'],
        ['FIND_ROW_JS', 'page/find.js'], ['PAGE_FIND_JS', 'browser/page_find.js'],
      ]) {
        const helper = await Bun.file(join(source, file)).text()
        script = script.replace(`/*${token}*/`, () => helper)
      }
      await emit(join(source, 'browser/strip.sha384'), createHash('sha384').update(script).digest('base64'))
    }
    if (name === 'settings') {
      const script = page.split('<script>')[1].split('</script>')[0]
        .replace('/*SETTINGS_REACT*/', () => settings)
      await emit(join(source, 'browser/settings.bundle.js'), settings)
      await emit(join(source, 'browser/settings.sha384'), createHash('sha384').update(script).digest('base64'))
    }
  }
  await emit(join(source, 'page/find.html'), `${renderToStaticMarkup(<Find />)}\n`)
}
