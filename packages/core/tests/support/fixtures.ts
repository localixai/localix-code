/**
 * Wire lines from the daemon's protocol page (`localixd/docs/protocol.md`), as the daemon sends
 * them: results are given without their id, which the driver fills from the request it answers.
 */
import { LOCALIX_PROTOCOL } from '@localix-ai/localixd-sdk'

export const S = '6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03'
const CWD = '/home/ana/shop'

export const GRANT = {
  'sessions.read': 'allow',
  'sessions.prompt': 'allow',
  'sessions.approve': 'allow',
  'sessions.cancel': 'allow',
  'sessions.start': 'allow',
  'sessions.configure': 'allow',
  'sessions.delete': 'deny',
  'fs.browse': 'allow',
  'files.read': 'allow',
  'files.write': 'allow',
  'git.write': 'allow',
  'usage.read': 'allow',
  'agents.login': 'allow',
  'mcp.local': 'allow',
  'daemon.update': 'allow',
  'devices.manage': 'allow',
  'account.manage': 'allow',
  'terminals.shell': 'deny',
}

export function initResult(protocol = LOCALIX_PROTOCOL) {
  return {
    protocolVersion: 2,
    info: { name: 'localixd', title: 'Localix', version: '0.1.0' },
    capabilities: { _meta: { 'ai.localix/protocol': protocol }, session: { delete: {} } },
    authMethods: [],
    _meta: {
      'ai.localix/daemon': {
        version: '0.1.0',
        protocol,
        harnesses: [
          {
            id: 'claude-acp',
            name: 'Claude Code',
            source: 'installed',
            state: 'ready',
            icon: '<svg/>',
          },
          { id: 'codex-acp', name: 'Codex', source: 'installed', state: 'ready' },
        ],
        access: { device: 'local', name: 'This machine', decisions: GRANT },
      },
    },
  }
}

export const ENTRY = {
  sessionId: S,
  cwd: CWD,
  title: 'list the files',
  updatedAt: '2026-11-29T12:00:02.400Z',
  _meta: {
    'ai.localix/harness': { id: 'claude-acp', name: 'Claude Code' },
    'ai.localix/turn': { state: 'idle', since: '2026-11-29T12:00:02.400Z' },
    'ai.localix/origin': 'made',
  },
}

export const LIST_RESULT = {
  sessions: [ENTRY],
}

export const DELETED = `{"jsonrpc":"2.0","method":"_ai.localix/sessions/changed","params":{"op":"deleted","sessionId":"${S}","cursor":"Lm2pQ7xR4vNa:16"}}`

export const CREATED = `{"jsonrpc":"2.0","method":"_ai.localix/sessions/changed","params":{"op":"created","sessionId":"${S}","session":{"sessionId":"${S}","cwd":"${CWD}","updatedAt":"2026-11-29T12:00:00.000Z","_meta":{"ai.localix/harness":{"id":"claude-acp","name":"Claude Code"},"ai.localix/turn":{"state":"idle"},"ai.localix/origin":"made"}},"cursor":"Lm2pQ7xR4vNa:12"}}`

export const NEW_RESULT = {
  sessionId: S,
  configOptions: [
    {
      type: 'select',
      configId: 'model',
      category: 'model',
      name: 'Model',
      currentValue: 'claude-acp/fast',
      options: [
        {
          groupId: 'claude-acp',
          name: 'Claude Code',
          options: [
            { name: 'Fast', value: 'claude-acp/fast' },
            { name: 'Smart', value: 'claude-acp/smart', description: 'Slower, better' },
          ],
        },
      ],
    },
    {
      type: 'select',
      configId: 'mode',
      category: 'mode',
      name: 'Mode',
      currentValue: 'ask',
      options: [
        { name: 'Ask', value: 'ask' },
        { name: 'Code', value: 'code' },
      ],
    },
  ],
  _meta: { 'ai.localix/harness': { id: 'claude-acp', name: 'Claude Code' } },
}

/** A session/update line; `meta` goes on the params, `updateMeta` on the update. */
export function update(body: Record<string, unknown>, meta: Record<string, unknown> = {}): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    method: 'session/update',
    params: { sessionId: S, update: body, _meta: meta },
  })
}

export const ECHO = (key: string) =>
  `{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"${S}","update":{"sessionUpdate":"user_message","messageId":"lxd1-u1","content":[{"type":"text","text":"list the files"}],"_meta":{"ai.localix/place":{"turn":"2"},"ai.localix/prompt":{"idempotencyKey":"${key}"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:6","ai.localix/at":1795953600000}}}`

export const RUNNING = `{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"${S}","update":{"sessionUpdate":"state_update","state":"running","_meta":{"ai.localix/place":{"turn":"2"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:7","ai.localix/at":1795953600012}}}`

export const ANSWER_CHUNK = `{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"${S}","update":{"sessionUpdate":"agent_message_chunk","messageId":"lxd1-m2","content":{"type":"text","text":"Here they are."},"_meta":{"ai.localix/place":{"turn":"2","answer":"3"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:8","ai.localix/at":1795953601200}}}`

export const IDLE = (stopReason = 'end_turn') =>
  `{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"${S}","update":{"sessionUpdate":"state_update","state":"idle","stopReason":"${stopReason}","_meta":{"ai.localix/place":{"turn":"2"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:9","ai.localix/at":1795953602400}}}`

export const REPLAYED_USER = `{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"${S}","update":{"sessionUpdate":"user_message_chunk","messageId":"lxd1-m3","content":{"type":"text","text":"list the files"},"_meta":{"ai.localix/place":{"turn":"4"}}}}}`

export const REPLAY_COMPLETE = `{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"${S}","update":{"sessionUpdate":"replay_complete"},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:9","ai.localix/history":{"older":"Kq3vX9mT2bLw.1.0","complete":true}}}}`

export const RESUME_RESULT = {
  configOptions: [NEW_RESULT.configOptions[0]],
  _meta: { 'ai.localix/harness': { id: 'claude-acp', name: 'Claude Code' } },
}

/** A `session/resume` answer with the chat's history in it (`ai.localix/page`): each
 *  `session/update`'s params (a line, or the message), oldest first. */
export function pageResult(
  lines: readonly (string | { readonly params: unknown })[],
  page: { from?: string; cursor?: string; older?: string | null; complete?: boolean } = {},
) {
  const older = page.older === undefined ? 'Kq3vX9mT2bLw.1.0' : page.older
  return {
    ...RESUME_RESULT,
    _meta: {
      'ai.localix/harness': { id: 'claude-acp', name: 'Claude Code' },
      'ai.localix/page': {
        from: page.from ?? 'newest',
        updates: lines.map(
          (line) =>
            (typeof line === 'string' ? (JSON.parse(line) as { params: unknown }) : line).params,
        ),
        cursor: page.cursor ?? 'Kq3vX9mT2bLw:9',
        ...(older === null ? {} : { older }),
        complete: page.complete ?? true,
      },
    },
  }
}

/** The chat opened with the person's message of its newest turn, and older history kept. */
export const PAGE_RESULT = pageResult([REPLAYED_USER])

export const HISTORY_RESULT = {
  complete: true,
  updates: [
    {
      sessionUpdate: 'user_message_chunk',
      messageId: 'lxd1-m1',
      content: { type: 'text', text: 'hello' },
      _meta: { 'ai.localix/place': { turn: '1' } },
    },
  ],
}

export const PERMISSION = `{"jsonrpc":"2.0","id":41,"method":"session/request_permission","params":{"sessionId":"${S}","title":"Run ls","subject":{"type":"tool_call","toolCall":{"toolCallId":"call-1","title":"Run ls","kind":"execute","status":"pending"}},"options":[{"optionId":"allow","name":"Allow","kind":"allow_once"},{"optionId":"always","name":"Always allow","kind":"allow_always"},{"optionId":"deny","name":"Deny","kind":"reject_once"}]}}`

export const LINK = `{"jsonrpc":"2.0","id":"q-7","method":"elicitation/create","params":{"sessionId":"${S}","mode":"url","elicitationId":"sign-in-1","url":"https://example.com/sign-in","message":"Sign in to the service"}}`

export const LINK_DONE =
  '{"jsonrpc":"2.0","method":"elicitation/complete","params":{"elicitationId":"sign-in-1"}}'

export const USAGE_RESULT = {
  usage: [
    {
      harness: 'claude-acp',
      state: 'ok',
      windows: [
        { id: 'five_hour', label: '5-hour', usedPercent: 42, resetsAt: '2026-11-29T15:00:00Z' },
        { id: 'weekly', label: 'Weekly', usedPercent: 17.5 },
      ],
      checkedAt: '2026-11-29T12:00:01Z',
      ageMs: 5000,
      stale: false,
    },
    {
      harness: 'codex-acp',
      state: 'unavailable',
      reason: 'not-supported',
      windows: [],
      checkedAt: '2026-11-29T12:00:06Z',
      ageMs: 0,
      stale: false,
    },
  ],
}
