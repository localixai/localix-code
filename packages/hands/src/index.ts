/**
 * The agent's hands in a browser, with no platform: the in-page probe (`probe/`, bundled by each
 * host and put into its pages), the outline with refs and the page's epochs (`reading.ts`,
 * `probe-replies.ts`), `interact` over a host's page (`PagePort`), the window tool's actions over a
 * host's tabs, pages and pictures (`HandsPorts`, `acts.ts`), steps, changes since the last whole
 * read, the tool's fields, its guide and its short words. A host gives the ports: Chrome's
 * extension, and the window's own pages on the Mac (Android next).
 */
export type { ActOp, Control } from './control.ts'
export { isPoint, named, pointOf, shortName } from './controls.ts'
export type { HandAction, HandsPorts, Subject } from './acts.ts'
export type { KeyedTab, Shot } from './tab.ts'
export { HandActs } from './acts.ts'
export type { Commands } from './commands/app.ts'
export { readWire } from './commands/wire.ts'
export { Reads } from './known.ts'
export { answered } from './answer.ts'
export type { PersonalTabs } from './dispatch.ts'
export { doersOf, NOT_YOURS, TAB_ACTIONS } from './dispatch.ts'
export { browserFields } from './fields.ts'
export type { FrameRead } from './frames.ts'
export { hasFrames, joined, placed } from './frames.ts'
export type { GroupInfo, TabInfo, WindowTabsPort } from './groups.ts'
export { WindowGroups } from './groups.ts'
export type { Where } from './guide.ts'
export type { KeyPrefix } from './keys.ts'
export type {
  Acted,
  DialogAnswer,
  Done,
  Interacted,
  PagePort,
  Picture,
  ProbeAct,
  Snapshot,
  SnapshotAsk,
} from './page.ts'
export { description, guide } from './guide.ts'
export { runInteract } from './interact.ts'
export type { ProbeOutcome, ProbeReply } from './probe-calls.ts'
export { ANSWER_ROUNDS, Notices, probeAnswer, unknownOutcome } from './probe-calls.ts'
export {
  readActed,
  readPageText,
  readPressed,
  readRect,
  readSelection,
  readSettled,
  readSnapshot,
  readSought,
  readStand,
  readWaited,
} from './probe-replies.ts'
export type { Notice, PageText, PageView } from './reading.ts'
export type { HandTab, Made, Place, Shows, TabsChrome } from './tabs.ts'
export { HandTabs } from './tabs.ts'
export { APP_FIELDS, APP_GUIDE } from './program/guide.ts'
export { Programs } from './program/programs.ts'
export type { ProgramPorts } from './program/programs.ts'
export { controlsOf, readTree } from './program/tree.ts'
export type { Tree } from './program/tree.ts'
