/**
 * The HTML of a chat page: the built bundle (`dist/webview/index.js`, `index.css`) under a strict
 * Content Security Policy. Nothing loads but the extension's own files; the one script runs by
 * its nonce; inline styles are allowed because the ui's motion sets them. Pure: the webview's
 * resource URIs and the nonce come in as text.
 */
export interface PageSources {
  /** `webview.cspSource`. */
  readonly cspSource: string
  readonly nonce: string
  readonly script: string
  readonly style: string
  /** Where the page is drawn; the ui spaces itself by it (`data-place` on `<html>`). */
  readonly place: Place
}

const PLACES = ['sidebar', 'editor'] as const
export type Place = (typeof PLACES)[number]

export function contentSecurityPolicy(cspSource: string, nonce: string): string {
  return [
    `default-src 'none'`,
    `img-src ${cspSource} data:`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${nonce}'`,
    `font-src ${cspSource}`,
  ].join('; ')
}

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** Text made safe inside an HTML attribute. */
export function escapeAttribute(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char)
}

export function pageHtml(sources: PageSources): string {
  const csp = escapeAttribute(contentSecurityPolicy(sources.cspSource, sources.nonce))
  return `<!doctype html>
<html lang="en" data-place="${sources.place}">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="stylesheet" href="${escapeAttribute(sources.style)}" />
    <title>Localix Code</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" nonce="${escapeAttribute(sources.nonce)}" src="${escapeAttribute(sources.script)}"></script>
  </body>
</html>
`
}
