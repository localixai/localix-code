/**
 * The wire's types: ACP v2 (`A`), the daemon's `_ai.localix` extension (`L`) and the method
 * tables that pair each method with its params and result. All generated (`bun run gen:acp`).
 */
export type * as A from './generated/acp.ts'
export type * as L from './generated/localix.ts'
export type {
  ClientNotifications,
  ClientRequests,
  DaemonNotifications,
  DaemonRequests,
  MetaKeys,
} from './generated/methods.ts'
