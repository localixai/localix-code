/**
 * What the model picker shows for each agent before its models: its tab greyed with what it
 * needs, and the pane beside the rail (Add, installing, its sign-in at each stage, not ready, a
 * chat with it, the models), and the sign-in's stage read the same from the view model wherever
 * it is drawn. Pure functions, every branch.
 */
import { describe, expect, test } from 'bun:test'

import type { AgentsView, HarnessView, RegistryAgentView } from '@localix-code/contracts'
import { askId, harnessId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { withAgents } from '../src/composer/model/agent-tabs.ts'
import type { Catalog } from '../src/composer/model/model-catalog.ts'
import { FAVOURITES } from '../src/composer/model/model-rows.ts'
import { ADD, paneOf } from '../src/composer/model/pane.ts'
import { signInStage } from '../src/home/sign-in-stage.ts'

const id = (raw: string) =>
  harnessId(raw) ??
  (() => {
    throw new Error(raw)
  })()

const CLI = id('localix-cli')
const CODEX = id('codex-acp')

const harness = (raw: string, name: string, state = 'ready'): HarnessView => ({
  id: id(raw),
  name,
  state,
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [{ id: 'openrouter', name: 'OpenRouter', description: null, kind: 'agent' }],
})

const cli = harness('localix-cli', 'Localix CLI')
const codex = harness('codex-acp', 'Codex')
const agents = (over: Partial<AgentsView> = {}): AgentsView => ({ ...EMPTY_STATE.agents, ...over })

const pane = (tab: string, view: AgentsView, models = 3, harnesses = [cli, codex]) =>
  paneOf({ tab, agents: view, harnesses, models }).kind

describe('the pane beside the rail', () => {
  test('Add and Favourites are their own; an agent ready and signed in shows its models', () => {
    expect(pane(ADD, agents())).toBe('add')
    expect(pane(FAVOURITES, agents())).toBe('models')
    expect(pane(CLI, agents({ signedIn: { [CLI]: 'authenticated' } }))).toBe('models')
  })

  test('an agent whose sign-in is not known yet shows its models', () => {
    expect(pane(CLI, agents())).toBe('models')
  })

  test('signed out, signing in, or a failed sign-in: its sign-in', () => {
    expect(pane(CLI, agents({ signedIn: { [CLI]: 'unauthenticated' } }))).toBe('signin')
    // Localix CLI signed out lists itself as its one model: its sign-in, not that row.
    expect(pane(CLI, agents({ signedIn: { [CLI]: 'unauthenticated' } }), 1)).toBe('signin')
    expect(pane(CLI, agents({ busy: { [CLI]: 'signin' } }))).toBe('signin')
    expect(
      pane(
        CLI,
        agents({ failed: { id: CLI, action: 'signin', message: 'The browser did not come back' } }),
      ),
    ).toBe('signin')
  })

  test('being installed, also before localixd lists it', () => {
    expect(pane(CODEX, agents({ busy: { [CODEX]: 'add' } }))).toBe('installing')
    expect(pane(CODEX, agents({ busy: { [CODEX]: 'add' } }), 0, [cli])).toBe('installing')
  })

  test('one that cannot run says so, whatever its sign-in, and a new state too', () => {
    const broken = harness('localix-cli', 'Localix CLI', 'broken')
    const odd = harness('localix-cli', 'Localix CLI', 'sleepy')
    const signedOut = agents({ signedIn: { [CLI]: 'unauthenticated' } })
    expect(pane(CLI, signedOut, 3, [broken])).toBe('unavailable')
    expect(pane(CLI, agents(), 3, [odd])).toBe('unavailable')
    expect(pane(CLI, agents(), 3, [harness('localix-cli', 'Localix CLI', 'outdated')])).toBe(
      'models',
    )
  })

  test('one whose own program is missing is not installed, which no reinstall mends', () => {
    const missing = harness('codex-acp', 'Codex', 'missing')
    expect(pane(CODEX, agents(), 3, [cli, missing])).toBe('not-installed')
    expect(pane(CODEX, agents({ signedIn: { [CODEX]: 'unauthenticated' } }), 3, [missing])).toBe(
      'not-installed',
    )
  })

  test('ready, signed in, with no model this chat can take: a chat with it', () => {
    expect(pane(CODEX, agents({ signedIn: { [CODEX]: 'authenticated' } }), 0)).toBe('new-chat')
  })
})

const tab = (name: string) => ({ id: name, name, icon: null, available: true, hint: null })

describe('the rail', () => {
  const named: Catalog = {
    tabs: [tab('localix-cli')],
    entries: [
      {
        value: 'localix-cli',
        name: 'Localix CLI',
        short: 'Localix CLI',
        description: null,
        provider: null,
        tab: tab('localix-cli'),
      },
    ],
    current: null,
  }

  test('every agent of the machine has a tab, the select’s first, and one being added last', () => {
    const adding: RegistryAgentView = {
      id: id('gemini'),
      name: 'Gemini CLI',
      version: '1.0.0',
      description: null,
      icon: null,
      install: null,
      unavailable: null,
      added: false,
    }
    const view = agents({ busy: { [id('gemini')]: 'add' } })
    const { tabs } = withAgents(named, view, [codex, cli], adding)
    expect(tabs.map((each) => each.id)).toEqual(['localix-cli', 'codex-acp', 'gemini'])
    expect(tabs[2]).toMatchObject({ available: false, hint: 'Gemini CLI: installing' })
  })

  test('a tab says what its agent needs, and its rows are greyed with it', () => {
    const view = agents({ signedIn: { [CLI]: 'unauthenticated' } })
    const catalog = withAgents(named, view, [cli], null)
    expect(catalog.tabs[0]).toMatchObject({
      available: false,
      hint: 'Localix CLI: sign in to choose a model',
    })
    expect(catalog.entries[0]?.tab.available).toBe(false)
  })

  test('an agent not ready is greyed by its state; one signing in by that', () => {
    const broken = harness('localix-cli', 'Localix CLI', 'broken')
    expect(withAgents(named, agents(), [broken], null).tabs[0]?.hint).toBe('Localix CLI: is broken')
    const missing = harness('localix-cli', 'Localix CLI', 'missing')
    expect(withAgents(named, agents(), [missing], null).tabs[0]?.hint).toBe(
      'Localix CLI: not installed',
    )
    const signing = agents({ busy: { [CLI]: 'signin' } })
    expect(withAgents(named, signing, [cli], null).tabs[0]?.hint).toBe('Localix CLI: signing in')
  })
})

describe('the sign-in’s stage', () => {
  const link = {
    kind: 'link' as const,
    id:
      askId('e-1') ??
      (() => {
        throw new Error('ask')
      })(),
    message: 'Sign in to OpenRouter',
    url: 'https://openrouter.ai/auth',
  }

  test('its ways, with why the last one failed, or nothing said', () => {
    expect(signInStage(agents(), CLI)).toEqual({ at: 'ways', why: null })
    expect(
      signInStage(agents({ failed: { id: CLI, action: 'signin', message: 'Timed out' } }), CLI),
    ).toEqual({
      at: 'ways',
      why: 'Timed out',
    })
    expect(
      signInStage(agents({ failed: { id: CODEX, action: 'signin', message: 'x' } }), CLI),
    ).toEqual({
      at: 'ways',
      why: null,
    })
  })

  test('starting, asked, then waiting on the page it opened', () => {
    const busy = { [CLI]: 'signin' as const }
    expect(signInStage(agents({ busy }), CLI)).toEqual({ at: 'starting' })
    expect(signInStage(agents({ busy, asking: { id: CLI, ask: link } }), CLI)).toEqual({
      at: 'asked',
      ask: link,
    })
    expect(
      signInStage(
        agents({ busy, waiting: { id: CLI, url: link.url, message: link.message } }),
        CLI,
      ),
    ).toEqual({
      at: 'waiting',
      url: link.url,
      message: link.message,
    })
  })

  test('another agent’s question is not this one’s', () => {
    const busy = { [CLI]: 'signin' as const }
    expect(signInStage(agents({ busy, asking: { id: CODEX, ask: link } }), CLI)).toEqual({
      at: 'starting',
    })
  })

  test('signed in, or needing none', () => {
    expect(signInStage(agents({ signedIn: { [CLI]: 'authenticated' } }), CLI)).toEqual({
      at: 'signed',
    })
    expect(signInStage(agents({ signedIn: { [CLI]: 'not_required' } }), CLI)).toEqual({
      at: 'signed',
    })
  })
})
