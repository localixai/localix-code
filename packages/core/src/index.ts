/**
 * The client of the daemon, sans I/O: `init` once, then `step` for every event the host sees.
 * The contract is `api.ts`; the state is opaque to the host but for `viewOf`.
 */
export type {
  Effect,
  EffectKind,
  EventKind,
  HostEvent,
  LogLevel,
  Persisted,
  StatusView,
  Stepped,
} from './api.ts'
export { EFFECT_KINDS, EVENT_KINDS, LOG_LEVELS } from './api.ts'
export type { CoreState } from './client.ts'
export { init, step, viewOf } from './client.ts'
export type {
  AskMethod,
  CallError,
  CallMethod,
  DaemonAsk,
  DaemonCall,
  DaemonNote,
  DaemonTell,
  NoteMethod,
} from './link.ts'
export { ASK_METHODS, callErrorOf, NOTE_METHODS } from './link.ts'
export type {
  AttentionEvent,
  CenterEvent,
  Held,
  ProgressEvent,
  Seen,
  SettledEvent,
} from './center.ts'
export { attentionOf, hold, increment, NOTHING_HELD, once, shareOf } from './center.ts'
export { diffFileOf, diffOfText, diffOfTexts } from './diff-file.ts'
export { terminalEntries } from './terminal-entries.ts'
export { terminalNames } from '@localix-code/view'
export type { DiffPlace } from './diff-file.ts'
export { bareState, stateOf } from './git/state.ts'
export { failure, refused } from './git/failure.ts'
export type { Refusal } from './git/failure.ts'
export type {
  Failure as GitFailure,
  GitOp,
  Repo as GitRepo,
  State as GitState,
} from '@localix-code/view/git'
