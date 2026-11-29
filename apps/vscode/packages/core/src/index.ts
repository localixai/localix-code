/**
 * The client of the daemon, sans I/O: `init` once, then `step` for every event the host sees.
 * The contract is `api.ts`; the state is opaque to the host but for `viewOf`.
 */
export type {
  CoreConfig,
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
export { PROTOCOL } from './daemon.ts'
