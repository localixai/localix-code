/**
 * Localix Code for VS Code's ui: React components that draw `contracts`' view model and emit its
 * intents (S20), on the editor's theme through the `--lx-*` tokens (S23). A page mounts `App`
 * with the state, its route, a `UiHost` and where it is drawn, and imports `./styles.css` once.
 */
export { App } from './app.tsx'
export type { AppProps } from './app.tsx'
export type { HostPanel, Slots } from './slots.tsx'
export { PRODUCTS } from './welcome/products.ts'
export { ProductPicture } from './welcome/pictures.tsx'
export type { Product } from './welcome/products.ts'
export type { SignIn, SignInWay } from './welcome/account.tsx'
export { SIGN_IN_WAYS } from './welcome/account.tsx'
export { TerminalScreen } from './controls/terminal-screen.tsx'
export { TerminalView } from './terminals/terminal-view.tsx'
export type { TerminalViewProps } from './terminals/terminal-view.tsx'
export { TerminalList } from './terminals/terminal-list.tsx'
export type { TerminalListProps } from './terminals/terminal-list.tsx'
export { fit as fitTerminal, keptFont as terminalFont } from './terminals/terminal-pad.ts'
export { keyOf as terminalKeyOf } from './controls/terminal-keys.ts'
export { HarnessIcon } from './controls/harness-icon.tsx'
export { EMPTY_DRAFT, PLACES } from './host.tsx'
export type { Draft, LinkSource, Place, Signal, UiHost } from './host.tsx'
// The page a host mounts: its store over the host's messages and intents, and the mount itself.
export { mount, Page, PageScope, placeOf } from './page/page.tsx'
export { UiScope } from './scope.tsx'
export type { UiScopeProps } from './scope.tsx'
export { mountWelcome } from './page/welcome-page.tsx'
export { createPageStore } from './page/store.ts'
export type { PageStore, Saved, StoreOptions } from './page/store.ts'

// A host's own controls, drawn as the chat's are.
export { Button, IconButton } from './controls/button.tsx'
export type { ButtonLook, ButtonProps } from './controls/button.tsx'
export { CopyCommand } from './controls/copy-command.tsx'
export type { CopyCommandProps } from './controls/copy-command.tsx'
// New Chat and History, for a host with no title bar over its chat (the app, Chrome's panel).
export { ChatCorner } from './chat-corner.tsx'
export { Dialog } from './controls/dialog.tsx'
export { ChatQuestions } from './sessions/chat-questions.tsx'
export { useSessionManage } from './home/session-manage.tsx'
export type { AskedChat, ChatQuestion } from './sessions/chat-questions.tsx'
export { Menu } from './controls/menu.tsx'
export type { MenuProps } from './controls/menu.tsx'
export { Segmented } from './controls/segmented.tsx'
export type { SegmentedProps } from './controls/segmented.tsx'
export type { DialogProps } from './controls/dialog.tsx'
export { Icon } from './icons/icon.tsx'
export type { IconName } from './lib/icon-names.ts'
// The chats' list, for a host that shows it in a place of its own (a phone's drawer).
export { SessionList } from './home/session-list.tsx'
export type { SessionListProps } from './home/session-list.tsx'
export { Markdown } from './session/items/markdown.tsx'
export { CodeView } from './session/tools/code-view.tsx'
export { fileCode } from './lib/code-text.ts'
export * from './kit/index.ts'
export * from './files/index.ts'
export * from './workspace/index.ts'
export * from './git/index.ts'
export {
  SETTINGS_ROW,
  SettingsItemRow,
  SettingsNotice,
  SettingsRow,
  SettingsSection,
} from './settings/settings.tsx'
export type { CrumbServer, CrumbsProps, CrumbWork } from './workspace/crumbs.tsx'
export { Crumbs } from './workspace/crumbs.tsx'
export { RailButton } from './controls/rail-button.tsx'
