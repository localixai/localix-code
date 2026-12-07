/**
 * The model picker in a chat that has started: its own agent's models from its select, and every
 * other agent's from the new chat's select, each of those starting a new chat when picked. Pure.
 */
import { describe, expect, test } from 'bun:test'

import type { HarnessView, OptionView } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

import { catalogOf } from '../src/composer/model/model-catalog.ts'
import { withElsewhere } from '../src/composer/model/elsewhere.ts'

const harness = (raw: string, name: string): HarnessView => ({
  id:
    harnessId(raw) ??
    (() => {
      throw new Error(raw)
    })(),
  name,
  state: 'ready',
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [],
})

const HARNESSES = [harness('claude-acp', 'Claude Agent'), harness('codex-acp', 'Codex')]

const select = (id: string, value: string, groups: Record<string, string[]>): OptionView =>
  ({
    id,
    name: 'Model',
    category: 'model',
    value,
    choices: {
      groups: Object.entries(groups).map(([group, values]) => ({
        id: group,
        name: null,
        values: values.map((each) => ({
          value: each,
          name: each,
          description: null,
          provider: null,
        })),
      })),
    },
  }) as unknown as OptionView

/** A Codex chat past its first turn: its select offers Codex alone. */
const CHAT = select('model', 'codex-acp/high', { 'codex-acp': ['codex-acp/high', 'codex-acp/low'] })
/** The new chat's select: every agent's models. */
const DRAFT = select('model', 'claude-acp/opus', {
  'claude-acp': ['claude-acp/opus', 'claude-acp/sonnet'],
  'codex-acp': ['codex-acp/high', 'codex-acp/low'],
})

const withTabs = () => {
  const own = catalogOf(CHAT, HARNESSES, null)
  // The machine's agents have tabs even where the chat's select names none (`withAgents`).
  const tabs = [
    ...own.tabs,
    { id: 'claude-acp', name: 'Claude Agent', icon: null, available: true, hint: null },
  ]
  return { ...own, tabs }
}

describe('another agent’s models in a started chat', () => {
  test('an agent the chat cannot take lists its models from the new chat’s select', () => {
    const { catalog, fresh } = withElsewhere(withTabs(), DRAFT, HARNESSES)
    const claude = catalog.entries.filter((entry) => entry.tab.id === 'claude-acp')
    expect(claude.map((entry) => entry.value)).toEqual(['claude-acp/opus', 'claude-acp/sonnet'])
    expect(fresh?.option).toBe('model')
    expect([...(fresh?.tabs ?? [])]).toEqual(['claude-acp'])
  })

  test('the chat’s own models stay its own, and its current one stays current', () => {
    const { catalog } = withElsewhere(withTabs(), DRAFT, HARNESSES)
    expect(catalog.entries.filter((entry) => entry.tab.id === 'codex-acp')).toHaveLength(2)
    expect(catalog.current?.value).toBe('codex-acp/high')
  })

  test('an agent’s entries take the tab the rail draws, greyed or not', () => {
    const tabs = withTabs()
    const greyed = {
      ...tabs,
      tabs: tabs.tabs.map((tab) =>
        tab.id === 'claude-acp' ? { ...tab, available: false, hint: 'Claude Agent: sign in' } : tab,
      ),
    }
    const { catalog } = withElsewhere(greyed, DRAFT, HARNESSES)
    expect(catalog.entries.find((entry) => entry.value === 'claude-acp/opus')?.tab.available).toBe(
      false,
    )
  })

  test('no new chat’s select, or a chat that still offers every agent: nothing is added', () => {
    expect(withElsewhere(withTabs(), null, HARNESSES).fresh).toBeNull()
    const whole = catalogOf(DRAFT, HARNESSES, null)
    expect(withElsewhere(whole, DRAFT, HARNESSES).fresh).toBeNull()
  })
})
