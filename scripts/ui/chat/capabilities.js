//! What the chat tells localixd it can show, as it begins a link (ACP v1 `initialize`). It reads
//! no file and runs no terminal of its own: localixd's agents do, and the chat draws what they did.
export const clientCapabilities = {
  fs: { readTextFile: false, writeTextFile: false },
  terminal: false,
  // The model picker shows an agent's on/off settings as switches.
  session: { configOptions: { boolean: {} } },
  // Subagents as ACP says them (`subagent_update`, `session_message`): subagents.js.
  subagents: {},
  // Commands' terminals, their output and exit, told by `_ai.localix/session/terminal`
  // (`terminals.js`), which ACP v1 has no update for.
  // A session's state and its background work (ACP's `state_update`), told by
  // `_ai.localix/session/state` (`background.js`).
  _meta: { 'ai.localix/protocol': 4, 'ai.localix/terminals': {}, 'ai.localix/state': {} },
}
