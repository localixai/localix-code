//! The bundled Settings form speaks the existing WebView protocol and keeps focus on updates.
import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'

test('a choice posts once, a host refusal restores it, and update actions use the same bridge', async () => {
  const window = new Window({ settings: { disableJavaScriptEvaluation: false } })
  try {
    const source = (name) => Bun.file(new URL(`../../../src/browser/${name}`, import.meta.url)).text()
    const [page, bundle] = await Promise.all([source('settings.html'), source('settings.bundle.js')])
    const document = window.document
    const body = page.split('<body>')[1]
    document.body.innerHTML = body.split('<script>')[0]
    const sent = []
    window.ipc = { postMessage(words) { sent.push(JSON.parse(words.slice(1))) } }
    const script = body.split('<script>')[1].split('</script>')[0].replace('/*SETTINGS_REACT*/', () => bundle)
    window.eval(`${script}\nwindow.P = P; window.U = U;`)
    const frame = { settings: { theme: 'system', font_size: 13 }, defaults: { theme: 'system', size: 13 },
      sizes: [12, 20], ui_fonts: [], code_fonts: [], glass: true, shortcuts: [] }
    const select = document.querySelector('#theme')
    expect(select.disabled).toBe(true)
    window.P(frame)
    select.focus()
    select.value = 'dark'
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
    expect(sent).toEqual([{ theme: 'dark' }])
    expect(select.value).toBe('dark')
    window.P(frame, 'Not changed')
    expect(select.value).toBe('system')
    expect(document.activeElement).toBe(select)
    window.U({ title: 'Localix Code', says: 'Ready', act: 'apply', button: 'Restart', progress: 60 })
    expect(document.querySelector('#u-bar').getAttribute('aria-valuenow')).toBe('60')
    Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'Restart').click()
    expect(sent.at(-1)).toEqual({ update: 'apply' })
    const failed = 'localixd 0.1.1 could not be installed: the host was out of reach'
    window.U({ title: 'Localix Code', says: 'Up to date.', localixd: failed, localixd_failed: true })
    const daemon = Array.from(document.querySelectorAll('small')).find((line) => line.textContent === failed)
    expect(daemon.className).toBe('failed')
  } finally {
    await window.happyDOM.close()
  }
})
