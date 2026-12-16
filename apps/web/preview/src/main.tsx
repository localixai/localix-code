/** The development workspace joins only the test account and scopes documents to each machine and root. */
// A stylesheet is imported for its effect: Vite bundles it.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/page.css'
// oxlint-disable-next-line import/no-unassigned-import
import '../../src/styles/tailwind.css'
// oxlint-disable-next-line import/no-unassigned-import
import './preview.css'
// The account cabinet's palette over the ui's tokens: after the ui's sheets, so it wins.
// oxlint-disable-next-line import/no-unassigned-import
import '../../src/styles/face.css'

import type { Scope } from '@localix-code/transport-relay'
import { deviceId, enroll, snapshot, webCrypto } from '@localix-code/transport-relay'
import { consoleLog } from '@localix-code/runtime'
import { applyPreferences, followOtherWindows } from '@localix-code/ui'
import type { Carry } from '@localix-code/ui'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { followNetwork } from '../../src/host/lifecycle.ts'
import { machineLocation } from '../../src/host/machine-location.ts'
import { machineWindow } from '../../src/host/machine-window.ts'
import { Machines } from '../../src/host/machines.ts'
import { relayConnect } from '../../src/host/relay-host.ts'
import { carriedOf, openBrowserWindow, windowOf } from '../../src/host/window-place.ts'
import { MachineApp } from '../../src/window/machine-app.tsx'

interface Ready {
  readonly second?: { machine: string; root: string }
  readonly relay: string
  readonly account: string
  readonly machine: string
  readonly token: string
  readonly root: string
  /** The first machine's own port: every machine is tried there first, and only it answers. */
  readonly local: string
}

const rig = async (path: string, said: unknown = {}): Promise<Record<string, unknown>> => {
  const answer = await fetch(`/rig/${path}`, { method: 'POST', body: JSON.stringify(said) })
  const read = (await answer.json()) as Record<string, unknown>
  if ('failed' in read) throw new Error(String(read['failed']))
  return read
}

/** The test account's token lasts ten minutes: one older than five is asked again, and the
 *  next connection takes the new one (a connection open meanwhile keeps its own). */
function freshToken(first: string): () => string {
  let token = first
  let at = Date.now()
  return () => {
    if (Date.now() - at > 300_000) {
      at = Date.now()
      void rig('token').then((said) => {
        token = String(said['token'])
      })
    }
    return token
  }
}

const element = (): HTMLElement => {
  const found = document.getElementById('root')
  if (found === null) throw new Error('the page has no root')
  return found
}

/**
 * The page's place while it is not the window yet: one quiet line in the middle of the ground
 * (joining, a code being approved), and, given `act`, the one button that goes on (Try Again,
 * Sign In). Never bare text in a corner.
 */
function say(text: string, act?: { readonly words: string; readonly run: () => void }): void {
  const root = element()
  root.className = 'preview-status'
  const line = document.createElement('p')
  line.textContent = text
  if (act === undefined) return root.replaceChildren(line)
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = act.words
  button.addEventListener('click', act.run)
  root.replaceChildren(line, button)
}

/** The device this page is for the account: joined once, kept in the browser. */
async function joined(ready: Ready, scope: Scope): Promise<string> {
  if ((await snapshot(scope)) === null) {
    say('Joining the preview machine…')
    const reach = { relay: ready.relay, token: ready.token }
    const show = (code: number) => {
      say(`Code ${String(code).padStart(6, '0')}: approved on the machine…`)
      void rig('approve', { code: String(code).padStart(6, '0') })
    }
    const enrolled = enroll(webCrypto, { reach, scope, name: 'Web preview', show })
    // The machine lists the request once it came; a busy machine may need a second look.
    for (let tries = 3; tries > 0; tries -= 1) {
      try {
        await rig('requests')
        break
      } catch (error) {
        if (tries === 1) throw error
      }
    }
    const ended = await enrolled
    if (ended !== 'joined') throw new Error(`joining ended as ${ended}`)
  }
  const kept = await snapshot(scope)
  if (kept === null) throw new Error('the device was not kept')
  return deviceId(webCrypto, kept.keys.signing.public)
}

/** Signed out of this browser tab (the machine stays signed in): the page asks to sign in again. */
const SIGNED_OUT = 'localix.preview.signed-out'

function signedOut(): boolean {
  if (sessionStorage.getItem(SIGNED_OUT) === null) return false
  say('You signed out of Localix Code in this browser.', {
    words: 'Sign In',
    run: () => {
      sessionStorage.removeItem(SIGNED_OUT)
      location.reload()
    },
  })
  return true
}

/** The test stand's machines, named as the stand's so they are never taken for the person's own. */
function standMachines(ready: Ready) {
  const list = [{ id: ready.machine, name: 'Test machine', root: ready.root, detail: 'Test stand' }]
  if (ready.second)
    list.push({
      id: ready.second.machine,
      name: 'Second test machine',
      root: ready.second.root,
      detail: 'Test stand',
    })
  return list
}

async function start(): Promise<void> {
  // The window as the person set it in Settings, before anything is drawn.
  applyPreferences()
  followOtherWindows()
  if (signedOut()) return
  const ready = (await rig('ready')) as unknown as Ready
  const scope: Scope = ['http://issuer.test', ready.account, ready.relay, 'localix-web']
  const list = standMachines(ready)
  const { machine, folder, kept, closed, route, openProject, select } = machineLocation(list)
  const id = await joined(ready, scope)
  await rig('shell', { id })
  const root = element()
  root.className = ''
  root.replaceChildren()
  const machines = new Machines()
  followNetwork(window, machines)
  const built = machineWindow({
    at: { id: machine.id, name: machine.name, folder, kept, closed },
    route,
    connect: relayConnect({
      reach: ((token) => () => ({ relay: ready.relay, token: token() }))(freshToken(ready.token)),
      scope,
      machine: machine.id,
      local: ready.local,
    }),
    signOut: () => {
      sessionStorage.setItem(SIGNED_OUT, '1')
      location.reload()
    },
    acts: null,
    // This window's own tabs and panes, with a tab torn out of another window in front.
    place: { name: windowOf(location.search), carry: carriedOf(location.search) },
    walk: true,
    hub: { machines, scope },
  })
  const { store, host } = built

  const parts = {
    store,
    readers: built.readers,
    docs: built.docs,
    agentWindow: true as const,
    layout: built.layout,
    asks: built.asks,
    folder,
    machine,
    list,
    select,
    add: async () => {
      const second = await rig('machine')
      select(String(second['machine']))
    },
    closed,
    walk: built.walk,
    closeProject: () => openProject(''),
    request: host.request,
    openProject,
    newWindow: (carried: Carry | null) => openBrowserWindow(carried),
    // The stand's machines, reached through its relay, as the Web's machines screen lists them.
    machines: {
      list: list.map((each) => ({ ...each, way: 'relay' as const })),
      current: machine.id,
      pick: select,
      self: 'This browser',
    },
  }
  createRoot(element()).render(
    <StrictMode>
      <MachineApp parts={parts} />
    </StrictMode>,
  )
}

// The test machine gone (the rig restarting with the preview's server) or not answering: said so,
// with the way to try again; what went wrong is the console's.
start().catch((error: unknown) => {
  consoleLog.warn(`the preview did not start: ${String(error)}`)
  say('The test machine is not answering.', { words: 'Try Again', run: () => location.reload() })
})
