/**
 * The shapes every workspace agrees on: ids, the view model (the transcript, sessions, the whole
 * state), the ops that change it, the bridge between host and page, and the decoders that parse
 * what crosses an edge. No logic beyond each shape's own rules.
 */
export * from './agents-busy.ts'
export * from './brand.ts'
export * from './context.ts'
export * from './bridge.ts'
export * from './chrome-scope.ts'
export * from './decode.ts'
export { decodeIntent } from './decode-bridge.ts'
export { decodeHostMessage } from './decode-host.ts'
export * from './install.ts'
export * from './machine.ts'
export * from './localix-account.ts'
export * from './ops.ts'
export * from './own-agent.ts'
export * from './phone-servers.ts'
export * from './prefs.ts'
export * from './session.ts'
export * from './state.ts'
export * from './terminal.ts'
export * from './terminals.ts'
export * from './tasks.ts'
export * from './transcript.ts'
export * from './window-tool.ts'
export * from './git-view.ts'
export * from './workspace-ask.ts'
