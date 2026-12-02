/**
 * Ids as brands (LS-TYPE-2): a string the type system tells apart from any other, made only by
 * its constructor here, which refuses an empty one. Everything that names a session, an item of
 * its transcript, a question put to the person, a harness or a prompt's idempotency key is one.
 */
declare const BRAND: unique symbol

/** `T` marked as `B`: assignable to `T`, never from it. */
export type Brand<T, B extends string> = T & { readonly [BRAND]: B }

/** A session, as the daemon names it (a UUID). */
export type SessionId = Brand<string, 'SessionId'>
/** One item of a transcript: a message's id, a tool call's id, or one the core made. */
export type ItemId = Brand<string, 'ItemId'>
/** A question the daemon put to this client (its JSON-RPC request id, as text). */
export type AskId = Brand<string, 'AskId'>
/** A harness: the agent a session runs in. Opaque: nothing branches on one (localixd D1). */
export type HarnessId = Brand<string, 'HarnessId'>
/** A prompt's idempotency key: the client makes one per prompt and matches the echo by it. */
export type PromptKey = Brand<string, 'PromptKey'>
/** A webview the host draws into: the sidebar, or one editor tab. */
export type ViewId = Brand<string, 'ViewId'>

function brander<B extends string>() {
  return (raw: string): Brand<string, B> | null =>
    raw.length > 0 ? (raw as Brand<string, B>) : null
}

export const sessionId = brander<'SessionId'>()
export const itemId = brander<'ItemId'>()
export const askId = brander<'AskId'>()
export const harnessId = brander<'HarnessId'>()
export const promptKey = brander<'PromptKey'>()
export const viewId = brander<'ViewId'>()
