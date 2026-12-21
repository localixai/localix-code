/**
 * The sheets of a phone's servers, as the phone app opens them (`apps/web/app/phone-sheets.tsx`):
 * Add Computer (`?dialog=add-server`), its two places and the page each opens over them, opened
 * on the computer while signed out (`?dialog=add-computer-out`), and one
 * server's sheet (`?dialog=server`), whose Keys opens as the sheet's next page. On servers told
 * here as the shell tells them, one ready server, a catalog of two agents and two keys, one given.
 */
import { PHONE_READY, phoneServersAt } from '@localix-code/fixtures'
import type { AgentMarks, AgentNames } from '@localix-code/ui'
import { AddServer, ServerSheet } from '@localix-code/ui'

type PhoneServers = ReturnType<typeof phoneServersAt>

const none = () => undefined
const done = () => Promise.resolve()

const NAMES: AgentNames = { claude: 'Claude Code', codex: 'Codex', llx: 'Localix CLI' }
const MARKS = {} as AgentMarks

const CATALOG = {
  base: 412_000_000,
  ready: false,
  agents: [
    { id: 'claude', label: 'Claude Code', megabytes: 96 },
    { id: 'codex', label: 'Codex', megabytes: 74 },
  ],
  keys: [
    { name: 'ANTHROPIC_API_KEY', label: 'Anthropic API Key' },
    { name: 'OPENAI_API_KEY', label: 'OpenAI API Key' },
  ],
} as const

function servers(): PhoneServers {
  return {
    ...phoneServersAt(PHONE_READY),
    catalog: () => Promise.resolve(CATALOG),
    keys: () => Promise.resolve(['ANTHROPIC_API_KEY']),
    setKey: done,
    size: () => Promise.resolve(1_840_000_000),
  }
}

export function AddServerStory() {
  return <AddServer open close={none} servers={servers()} marks={MARKS} create={done} />
}

/** Add Computer opened on the computer from the window, the Localix Account not signed in. */
export function AddComputerSignedOutStory() {
  return (
    <AddServer
      open
      at="computer"
      close={none}
      servers={servers()}
      marks={MARKS}
      create={done}
      account={{ need: 'out', signIn: none }}
    />
  )
}

export function ServerStory() {
  return (
    <ServerSheet
      servers={servers()}
      id="s1"
      close={none}
      names={NAMES}
      openAgents={none}
      removed={none}
    />
  )
}
