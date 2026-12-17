/**
 * The HTML of a chat page: the built bundle (`dist/webview/index.js`, `index.css`) under a strict
 * Content Security Policy. Nothing loads but the extension's own files; the one script runs by
 * its nonce; inline styles are allowed because the ui's motion sets them. Pure: the webview's
 * resource URIs and the nonce come in as text. Beside it, the page of a place that waits for the
 * person (`waitPageHtml`): the ui's own sheet with no bundle, one quiet line and one button.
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
    `img-src ${cspSource} data: blob:`,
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

/** The document's head: the policy, the ui's stylesheet and the title. */
function head(sources: Omit<PageSources, 'script' | 'place'>): string {
  const csp = escapeAttribute(contentSecurityPolicy(sources.cspSource, sources.nonce))
  return `  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="stylesheet" href="${escapeAttribute(sources.style)}" />
    <title>Localix Code</title>
  </head>`
}

export function pageHtml(sources: PageSources): string {
  return `<!doctype html>
<html lang="en" data-place="${sources.place}">
${head(sources)}
  <body>
    <div id="root"></div>
    <script type="module" nonce="${escapeAttribute(sources.nonce)}" src="${escapeAttribute(sources.script)}"></script>
  </body>
</html>
`
}

/** What a waiting place says: its one line, and the words of its one button. */
export interface WaitWords {
  readonly line: string
  readonly action: string
}

/**
 * A place that cannot be the chat yet and says why, as the ui says it where a place would wait
 * for nothing (`.lx-wait-why`, `home/machine-wait.tsx`): one quiet line and the one thing to do
 * under it, the ui's ink button, from the bundle's own sheet so it takes the editor's theme. Its
 * one script posts a message when the button is pressed; nothing else of the chat is loaded.
 */
export function waitPageHtml(sources: Omit<PageSources, 'script'>, words: WaitWords): string {
  return `<!doctype html>
<html lang="en" data-place="${sources.place}">
${head(sources)}
  <body>
    <div class="lx-ground lx-app">
      <div class="lx-wait-why" role="status">
        <p class="lx-wait-hint">${escapeAttribute(words.line)}</p>
        <button type="button" class="lx-button lx-button-ink">${escapeAttribute(words.action)}</button>
      </div>
    </div>
    <script nonce="${escapeAttribute(sources.nonce)}">
      const editor = acquireVsCodeApi()
      document.querySelector('button').addEventListener('click', () => editor.postMessage('press'))
    </script>
  </body>
</html>
`
}
