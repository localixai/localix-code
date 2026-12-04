/**
 * What every host of the core shares, whatever it runs in: the loop that steps the core and carries
 * out its effects one at a time, the table of those effects over the host's ports, and the
 * connection to localixd over the SDK on any transport the host opens (a process's stdio in the
 * editor, the window's pipe in the app). Nothing here knows an editor, a window or a file system.
 */
export type { ChangedFile, EffectPorts } from './handlers.ts'
export { effectHandlers } from './handlers.ts'
export type { LinkDeps } from './link.ts'
export { DaemonLink, watched } from './link.ts'
export type { Log } from './log.ts'
export { describeError, logFailure } from './log.ts'
export type { HostIntents, HostOwn, HostParts, IntentHandlers } from './intent-router.ts'
export {
  HOST_HANDLED,
  HOST_REQUIRED,
  hostAbilities,
  intentHandlers,
  routeIntent,
} from './intent-router.ts'
export type { ParsedLink } from './parse-link.ts'
export { parseLink } from './parse-link.ts'
export type { ChainPorts, PromptChain } from './prompt-chain.ts'
export { promptChain } from './prompt-chain.ts'
export type { ContextReaders } from './resolve-draft.ts'
export { linesLabel, readableContext, resolveDraft } from './resolve-draft.ts'
export type { Loop, LoopOptions } from './loop.ts'
export { createLoop } from './loop.ts'
export type { EffectHandlers } from './registry.ts'
export { runEffect } from './registry.ts'
