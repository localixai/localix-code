/**
 * The page inside a webview: connects the page store to the editor through `acquireVsCodeApi()`
 * (intents out with `postMessage`, the host's messages in from the window), keeps the route and
 * drafts in the webview's saved state (chips a page of an older shape saved are dropped), mounts
 * the ui, and says `ready` so the host sends a snapshot and the route.
 */
// A stylesheet is imported for its effect: Vite bundles it.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/page.css'
// Tailwind's theme and utilities, in layers under the ui's own sheets.
// oxlint-disable-next-line import/no-unassigned-import
import './tailwind.css'
// The editor's theme over the ui's tokens: after the ui's sheets, so it wins.
// oxlint-disable-next-line import/no-unassigned-import
import './editor-theme.css'

import { decodeHostMessage } from '@localix-code/contracts'
import type { Draft, Saved } from '@localix-code/ui'

import { createPageStore, mount } from '@localix-code/ui'

interface VsCodeApi {
  readonly postMessage: (message: unknown) => void
  readonly getState: () => unknown
  readonly setState: (state: unknown) => void
}

declare function acquireVsCodeApi(): VsCodeApi

/** Chips a draft keeps across a reload; a state saved by an older page may hold other parts. */
const CHIP_KINDS: ReadonlySet<unknown> = new Set(['ref', 'image'])

function cleanDraft(draft: Draft): Draft {
  const parts = Array.isArray(draft.parts) ? draft.parts : []
  return {
    text: typeof draft.text === 'string' ? draft.text : '',
    parts: parts.filter((part: { readonly kind?: unknown }) => CHIP_KINDS.has(part.kind)),
  }
}

function savedState(raw: unknown): Saved | null {
  if (typeof raw !== 'object' || raw === null || !('route' in raw) || !('drafts' in raw))
    return null
  const saved = raw as Saved
  const drafts = Object.fromEntries(
    Object.entries(saved.drafts).map(([key, draft]) => [key, cleanDraft(draft)]),
  )
  return { ...saved, drafts }
}

const vscode = acquireVsCodeApi()
const store = createPageStore({
  // The editor's own postMessage, which takes no target origin.
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  post: (intent) => vscode.postMessage(intent),
  saved: savedState(vscode.getState()),
  save: (saved) => vscode.setState(saved),
})

window.addEventListener('message', (event: MessageEvent) => {
  const message = decodeHostMessage(event.data)
  if (message) store.receive(message)
})

// The host's page carries `<div id="root">`; a page without one gets it here.
const root =
  document.getElementById('root') ?? document.body.appendChild(document.createElement('div'))
mount(root, store, { here: 'vscode' })
// oxlint-disable-next-line unicorn/require-post-message-target-origin
vscode.postMessage({ type: 'ready' })
