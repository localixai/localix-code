//! The bundled Settings form speaks the existing WebView protocol and keeps focus on updates.
import { expect, test } from 'bun:test'
import { all, between, one, open, source, sure } from '../test-page'
import type { SettingsFrame, UpdateRow } from './settings-types'

/** What Settings' page script puts on its window: the settings told (with a refusal), the update row. */
interface SettingsPage {
  P(frame: SettingsFrame & { shortcuts: unknown[] }, refused?: string): void
  U(row: UpdateRow): void
}

test('a choice posts once, a host refusal restores it, and update actions use the same bridge', async () => {
  const { window, close } = open<SettingsPage>()
  try {
    const [page, bundle] = await Promise.all([
      source('browser/settings.html'),
      source('browser/settings.bundle.js'),
    ])
    const document = window.document
    const body = sure(page.split('<body>')[1], 'the page body')
    document.body.innerHTML = sure(body.split('<script>')[0], 'the markup')
    const sent: unknown[] = []
    window.ipc = {
      postMessage(words) {
        sent.push(JSON.parse(words.slice(1)))
      },
    }
    const script = between(body, 'script').replace('/*SETTINGS_REACT*/', () => bundle)
    window.eval(`${script}\nwindow.P = P; window.U = U;`)
    const frame = {
      settings: { theme: 'system', font_size: 13 },
      defaults: { theme: 'system', size: 13 },
      sizes: [12, 20] as const,
      ui_fonts: [],
      code_fonts: [],
      glass: true,
      shortcuts: [],
    }
    const select = one<HTMLSelectElement>(document, '#theme')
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
    window.U({
      title: 'Localix Code',
      says: 'Ready',
      act: 'apply',
      button: 'Restart',
      progress: 60,
    })
    expect(one(document, '#u-bar').getAttribute('aria-valuenow')).toBe('60')
    sure(
      all(document, 'button').find((button) => button.textContent === 'Restart'),
      'Restart',
    ).click()
    expect(sent.at(-1)).toEqual({ update: 'apply' })
    const failed = 'localixd 0.1.1 could not be installed: the host was out of reach'
    window.U({
      title: 'Localix Code',
      says: 'Up to date.',
      localixd: failed,
      localixd_failed: true,
    })
    const daemon = sure(
      all(document, 'small').find((line) => line.textContent === failed),
      'the failure',
    )
    expect(daemon.className).toBe('failed')
  } finally {
    await close()
  }
})
