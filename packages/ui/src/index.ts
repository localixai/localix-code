/**
 * Localix Code for VS Code's ui: React components that draw `contracts`' view model and emit its
 * intents (S20), on the editor's theme through the `--lx-*` tokens (S23). A page mounts `App`
 * with the state, its route, a `UiHost` and where it is drawn, and imports `./styles.css` once.
 */
export { App } from './app.tsx'
export type { AppProps } from './app.tsx'
export type { Slots } from './slots.tsx'
export { EMPTY_DRAFT, PLACES } from './host.tsx'
export type { Draft, LinkSource, Place, Signal, UiHost } from './host.tsx'
// The page a host mounts: its store over the host's messages and intents, and the mount itself.
export { mount } from './page/page.tsx'
export { createPageStore } from './page/store.ts'
export type { PageStore, Saved, StoreOptions } from './page/store.ts'

// A host's own controls, drawn as the chat's are.
export { IconButton } from './controls/button.tsx'
