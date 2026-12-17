/**
 * A chat page's HTML: the strict CSP with exactly the allowed sources, the script run only by
 * its nonce, the bundle's two files, and nothing a source could break out of an attribute with.
 */
import { describe, expect, test } from 'bun:test'

import {
  contentSecurityPolicy,
  escapeAttribute,
  pageHtml,
  waitPageHtml,
} from '../src/webview/page-html.ts'

const SOURCES = {
  cspSource: 'https://file+.vscode-resource.vscode-cdn.net',
  nonce: 'abc123+/=',
  script: 'https://file+.vscode-resource.vscode-cdn.net/ext/dist/webview/index.js',
  style: 'https://file+.vscode-resource.vscode-cdn.net/ext/dist/webview/index.css',
  place: 'sidebar',
} as const

describe('contentSecurityPolicy', () => {
  test('nothing by default; images, styles and fonts from the extension; scripts by nonce', () => {
    expect(contentSecurityPolicy('SRC', 'N')).toBe(
      "default-src 'none'; img-src SRC data: blob:; style-src SRC 'unsafe-inline'; script-src 'nonce-N'; font-src SRC",
    )
  })
})

describe('pageHtml', () => {
  const html = pageHtml(SOURCES)

  test('says where the page is drawn', () => {
    expect(html).toContain('<html lang="en" data-place="sidebar">')
  })

  test('carries the policy, the stylesheet and the one script with its nonce', () => {
    expect(html).toContain('http-equiv="Content-Security-Policy"')
    expect(html).toContain(`script-src &#39;nonce-${SOURCES.nonce}&#39;`)
    expect(html).toContain(`<link rel="stylesheet" href="${SOURCES.style}" />`)
    expect(html).toContain(`nonce="${SOURCES.nonce}" src="${SOURCES.script}"`)
    expect(html.match(/<script/g)?.length).toBe(1)
  })

  test('has no inline script and loads nothing from elsewhere', () => {
    expect(html).not.toMatch(/<script[^>]*>[^<]+<\/script>/)
    expect(html).not.toMatch(/https?:\/\/(?!file\+\.vscode-resource)/)
  })

  test('a quote in a source cannot end its attribute', () => {
    const evil = pageHtml({ ...SOURCES, script: 'x" onload="alert(1)' })
    expect(evil).not.toContain('" onload="')
    expect(escapeAttribute(`<a href="x">'&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;')
  })
})

describe('waitPageHtml', () => {
  const words = { line: 'Works in a <trusted> folder.', action: 'Trust This Folder…' }
  const html = waitPageHtml(SOURCES, words)

  test('one quiet line and one ink button inside the app ground, its words made safe', () => {
    expect(html).toContain('<div class="lx-ground lx-app">')
    expect(html).toContain('<p class="lx-wait-hint">Works in a &lt;trusted&gt; folder.</p>')
    expect(html).toContain(
      '<button type="button" class="lx-button lx-button-ink">Trust This Folder…</button>',
    )
    expect(html.match(/<button/g)?.length).toBe(1)
  })

  test("takes the ui's sheet under the same policy, and none of the chat's bundle", () => {
    expect(html).toContain(`<link rel="stylesheet" href="${SOURCES.style}" />`)
    expect(html).toContain(`<script nonce="${SOURCES.nonce}">`)
    expect(html).not.toContain(SOURCES.script)
    expect(html.match(/<script/g)?.length).toBe(1)
  })
})
