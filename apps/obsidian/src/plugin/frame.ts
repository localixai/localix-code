/**
 * The chat's page in a frame of its leaf. The page is part of the plugin's one file, so it is
 * loaded from addresses made for it as the plugin starts (`pageAddress`) and let go as it stops.
 * Obsidian moves a leaf between tabs and windows by moving its element, which makes the browser
 * load the frame again: each load is handed a new port, and the page starts from what it saved.
 */
import { script, style } from 'virtual:localix-page'

import type { FromPage, Place, Start, ToPage } from '../bridge.ts'
import { START } from '../bridge.ts'

const POLICY = [
  `default-src 'none'`,
  // No address of the web: a picture an answer names would tell its server it was read.
  `img-src data: blob:`,
  `media-src data: blob:`,
  `style-src 'unsafe-inline'`,
  `script-src blob:`,
  `font-src data:`,
].join('; ')

export interface PageAddress {
  readonly url: string
  readonly release: () => void
}

/** The page's document and its script, as addresses of this window. Its styles are in the
 *  document: Obsidian's own policy, which a frame made here inherits, loads none from an address. */
export function pageAddress(): PageAddress {
  const urls: string[] = []
  const address = (text: string, type: string): string => {
    const url = URL.createObjectURL(new Blob([text], { type }))
    urls.push(url)
    return url
  }
  const url = address(
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${POLICY}" />
    <style>${style.replaceAll('</', '<\\/')}</style>
    <title>Localix Code</title>
  </head>
  <body>
    <div id="root"></div>
    <script src="${address(script, 'text/javascript')}"></script>
  </body>
</html>`,
    'text/html',
  )
  return {
    url,
    release: () => {
      for (const each of urls) URL.revokeObjectURL(each)
    },
  }
}

export interface FramePorts {
  readonly url: string
  readonly saved: () => unknown
  readonly place: () => Place
  readonly heard: (message: FromPage) => void
}

export class PageFrame {
  private readonly element: HTMLIFrameElement
  private port: MessagePort | null = null

  constructor(
    parent: HTMLElement,
    private readonly ports: FramePorts,
  ) {
    this.element = parent.createEl('iframe', {
      cls: 'localix-page',
      attr: { title: 'Localix Code' },
    })
    this.element.addEventListener('load', () => this.loaded())
    this.element.src = ports.url
  }

  /** To the page; dropped while none is loaded, since one that loads asks for everything. */
  post(message: ToPage): void {
    this.port?.postMessage(message)
  }

  focus(): void {
    this.element.contentWindow?.focus()
  }

  shown(): boolean {
    return this.element.isShown()
  }

  dispose(): void {
    this.port?.close()
    this.port = null
    this.element.remove()
  }

  private loaded(): void {
    this.port?.close()
    const { port1, port2 } = new MessageChannel()
    this.port = port1
    port1.addEventListener('message', ({ data }: MessageEvent<FromPage>) => this.ports.heard(data))
    port1.start()
    const start: Start = { type: START, saved: this.ports.saved(), place: this.ports.place() }
    this.element.contentWindow?.postMessage(start, origin, [port2])
  }
}
