/**
 * Localix Code for VS Code's ui: React components that draw `contracts`' view model and emit its
 * intents (S20), on the editor's theme through the `--lx-*` tokens (S23). A page mounts `App`
 * with the state, its route, a `UiHost` and where it is drawn, and imports `./styles.css` once.
 */
export { App } from './app.tsx'
export type { AppProps } from './app.tsx'
export type { Slots } from './slots.tsx'
export { WELCOMED } from './welcome/products.ts'
export { ProductPicture } from './welcome/pictures.tsx'
export type { Welcomed } from './welcome/products.ts'
export { AccountGate, spacedCode } from './welcome/gate.tsx'
export type { GateStage } from './welcome/gate.tsx'
export { NeedsAccount, NEEDS_ACCOUNT_WORDS } from './home/needs-account.tsx'
export type { AccountAsk, AccountNeed } from './home/needs-account.tsx'
export { JoinAsk } from './welcome/join-ask.tsx'
export type { JoinStage } from './welcome/join-ask.tsx'
export { TerminalScreen } from './controls/terminal-screen.tsx'
export { TerminalView } from './terminals/terminal-view.tsx'
export type { TerminalViewProps } from './terminals/terminal-view.tsx'
export { keyOf as terminalKeyOf } from './controls/terminal-keys.ts'
export { HarnessIcon } from './controls/harness-icon.tsx'
export { EMPTY_DRAFT, PLACES } from './host.tsx'
export type { Draft, LinkSource, Place, Signal, UiHost } from './host.tsx'
// The page a host mounts: its store over the host's messages and intents, and the mount itself.
export { mount, Page, PageScope, placeOf } from './page/page.tsx'
export { UiScope } from './scope.tsx'
export type { UiScopeProps } from './scope.tsx'
export { createPageStore } from './page/store.ts'
export { savedState } from './page/saved.ts'
export type { PageStore, Saved, StoreOptions } from './page/store.ts'

// The layout primitives a screen is put together with (docs/client-architecture.md).
export { Grid, Inline, Pane, Split, Stack } from './layout/layout.tsx'
export type {
  Column,
  GridProps,
  InlineProps,
  PaneProps,
  Space,
  SplitProps,
  StackProps,
} from './layout/layout.tsx'
// A host's own controls, drawn as the chat's are.
export { Button, IconButton } from './controls/button.tsx'
export type { ButtonLook, ButtonProps } from './controls/button.tsx'
export { CopyCommand } from './controls/copy-command.tsx'
export type { CopyCommandProps } from './controls/copy-command.tsx'
// New Session, History and Settings, for a host whose chat is a panel.
export { ChatCorner } from './chat-corner.tsx'
export { ChatLinks } from './chat-links.tsx'
export type { ChatLink } from './chat-links.tsx'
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
export * from './files/index.ts'
export * from './workspace/index.ts'
export type { CrumbServer, CrumbsProps, CrumbWork } from './workspace/crumbs.tsx'
export { Crumbs } from './workspace/crumbs.tsx'
// The machines a window can reach, as a host gives them to the machines screen.
export type { MachineEntry, MachineWay, MachinesSlot } from './machines/machine-list.ts'
export { AddMachine } from './machines/add-machine.tsx'
export { AccessAsks } from './home/access-ask.tsx'
export { HostProvider } from './host.tsx'
export { joinLine } from './first-run/computer-setup.tsx'
// How a mode reads, for a host that says it in a place of its own.
export { modeLook } from './composer/mode-look.ts'
export { valueName } from './composer/model/model-catalog.ts'
export { beginSignIn } from './home/sign-in-page.ts'
export { AccountButton } from './home/account-foot.tsx'
// An id made in the window, where `crypto.randomUUID` is not offered too (a page not secure).
export { uuid } from './lib/prompt-key.ts'
export { applyPreferences, followOtherWindows, preferences } from './lib/preferences.ts'
export { terminalShot } from './terminals/terminal-shot.ts'
export { followWindowTitle } from './workspace/window-title.ts'
export { followEvents } from './workspace/follow-events.ts'
export type { ShownElsewhere } from './workspace/shown-elsewhere.ts'
export type { NoticeTeller, WaitingNotice } from './workspace/follow-events.ts'
export type { NoticeAnswer, NoticePress } from './workspace/notice-answers.ts'
export type { WorkNow } from './workspace/work-notice.ts'
export { takeAnywhereKeys } from './workspace/anywhere.ts'
export type { AnywhereKeyId } from './workspace/key-table.ts'
export { keyLabel } from './workspace/keys.ts'
// The text of other apps, where the host's shell has a way there: its small window, and what is open.
export type { WingNow, WingPlace, WingPort, WingTold } from './wing/wing-port.ts'
export { followOpenNow } from './wing/open-now.ts'
export { beginsWithMac, letMac, macSaid } from './wing/mac-chats.ts'
export { setWing, wingOn } from './wing/wing-on.ts'
export { followCallWay } from './wing/call-way.ts'
export { followWingWay } from './wing/wing-way.ts'
export { chatPlace } from './wing/chat-place.ts'
export { chatOf as routeChat } from './workspace/route.ts'
export {
  answerHandsAsk,
  askHands,
  dropHandsAsk,
  followHandsAsks,
  handsAskNow,
  handsAsksNow,
  mirrorHandsAsks,
} from './spot/hands-ask.ts'
export type { HandsAskTold } from './spot/hands-ask.ts'
export type { Idea } from './spot/idea.ts'
export { isSettings } from './spot/places.ts'
export { atPage } from './lib/at-page.ts'
export { pageChannel } from './lib/page-channel.ts'
export type { PageChannel } from './lib/page-channel.ts'
export { followDraftWay } from './wing/draft-way.ts'
export { CANS, PARTS } from './spot/spot.ts'
export type { Spot } from './spot/spot.ts'
export { mountSpot } from './spot/spot-page.tsx'
export { SPOT_REFUSALS } from './spot/spot-port.ts'
export type {
  Around,
  Look,
  MenuCommand,
  SpotHow,
  SpotLeaves,
  SpotNow,
  SpotPort,
  SpotPut,
  SpotShot,
  SpotTold,
} from './spot/spot-port.ts'
export { SpotTalk } from './spot/spot-talk.ts'
export { chatsShown } from './spot/spot-asked.ts'
export type { RecentChat } from './workspace/recent-chats.ts'
export { followRecents } from './workspace/recent-chats.ts'
export type { SharedIn } from './workspace/shared-in.ts'
export { showNewSession, takeShared } from './workspace/shared-in.ts'
export { NOTICE_ANSWERS } from './workspace/notice-answers.ts'
// The phone drawer's parts and its gestures, one for every host that shows the drawer (the
// workspace on a phone, the phone's app).
export { DrawerFoot } from './drawer/drawer-parts.tsx'
export type { DrawerFootProps, FootAction } from './drawer/drawer-parts.tsx'
export { DrawerPages } from './drawer/drawer-pages.tsx'
export type { DrawerPage } from './drawer/drawer-pages.tsx'
export { useDrawerPull } from './lib/drawer-pull.ts'
export type { DrawerParts, PullAt } from './lib/drawer-pull.ts'
export { FLICK, track, velocity } from './lib/fling.ts'
export type { Sample } from './lib/fling.ts'
export { moreToTheRight, scrollsSideways } from './lib/swipe.ts'
export { feelTouch, HAND_TOUCHES, setTouchPlayer } from './lib/feel.ts'
export { setMediaStream } from './lib/media-stream.ts'
export type { OpenStream, Playing } from './lib/media-stream.ts'
export { setClipboardReader } from './lib/clipboard.ts'
export { setGestureEdges } from './lib/edges.ts'
export type { BackStep } from './lib/back-follow.ts'
export { BACK_PHASES, followBack } from './lib/back-follow.ts'
export type { BackAct } from './lib/back-steps.ts'
export { backLeaves, backNow, watchBack } from './lib/back-steps.ts'
// What an app around the page gives it: the hand's cues of each chat, and links that leave it.
export { watchCues } from './lib/cue-watch.ts'
export { askAboutLink, watchLinks } from './page/link-leave.tsx'
export type { LinkActions } from './page/link-leave.tsx'
export type { HandTouch } from './lib/feel.ts'
export * from './first-run/index.ts'
export * from './servers/index.ts'
// What a computer's app around the page gives it: the localixd it keeps, and its menu bar made
// from the one shortcut table, its items done as their keys are.
export type { Keeper, KeeperTold, KeeperUpdated, KeptCopy } from './home/keeper.ts'
export type { AppUpdate, AppUpdates, AppUpdateState } from './home/app-updates.ts'
export type { AppSettings } from './home/settings-app.tsx'
export { checkForUpdates } from './home/settings-keeper.tsx'
export { menuGroups } from './workspace/menu-groups.ts'
export { followMenuOff, menuOff } from './workspace/menu-off.ts'
export type { MenuGroup, MenuItemAsked } from './workspace/menu-groups.ts'
export { bindings, followBindings } from './workspace/shortcuts.ts'
export { menuFired } from './workspace/use-workspace-keys.ts'
export { eventFired } from './workspace/event-center.tsx'
export type { OnDisk } from './workspace/tree-ways.ts'
export { followDrops, setComputerFiles } from './drag/computer.ts'
export { BUSY } from './lib/session-facts.ts'
export type { ComputerFiles, ComputerPlace, Walked } from './drag/computer.ts'
export { DevicesContext } from './device/devices-port.ts'
export type { DevicesPort, LiveScreen } from './device/devices-port.ts'
export { WebPagesContext } from './web/web-context.ts'
export { newPageId, openInside } from './web/in-app.ts'
export { onThisDevice } from './web/page-address.ts'
export { pageTitles } from './web/page-keeper.tsx'
export { pageSight } from './web/page-sight.ts'
export { pageWorkBegins, setPageWorkStop, stopPageWork, usePageWorking } from './web/page-work.ts'
export type {
  FindAsk,
  Found,
  PageCut,
  PageOver,
  PagePlace,
  PageStands,
  PageUnder,
  PageSize,
  PageState,
  PickedElement,
  WebPages,
} from './web/web-pages.ts'
