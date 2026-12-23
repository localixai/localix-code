/**
 * The agent's hands in a browser, with no platform: the in-page probe (`probe/`, bundled by each
 * host and put into its pages), the outline with refs and the page's epochs (`reading.ts`,
 * `probe-replies.ts`), `interact` over a host's page (`PagePort`), the window tool's actions over a
 * host's tabs, pages and pictures (`HandsPorts`, `acts.ts`), steps, changes since the last whole
 * read, the tool's fields, its guide and its short words. A host gives the ports: the
 * window's own pages on the Mac (Android next).
 */
export type { HandAction, HandsPorts, KeyedTab, Shot, Subject } from './acts.ts'
export { HandActs, Reads } from './acts.ts'
export { answered } from './answer.ts'
export { browserFields } from './fields.ts'
export type {
  Acted,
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
