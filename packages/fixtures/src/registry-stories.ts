/**
 * The ACP registry as long as it is: forty-odd agents, the ranked ones first, some that cannot be
 * installed on this machine among them as the daemon lists them (the list puts them last), so
 * the agents panel shows its registry drawn in parts and, with a pointer, scrolling inside its
 * own region.
 */
import type { RegistryAgentView } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

import { agentsStory } from './agents-base.ts'
import { must } from './fixtures.ts'
import type { Story } from './story-types.ts'

const NAMES = [
  'Cursor',
  'Qwen Code',
  'Cline',
  'Goose',
  'Kimi Code',
  'Kilo',
  'Grok Build',
  'Amp',
  'Google Antigravity',
  'Auggie CLI',
  'Autohand Code',
  'Bob',
  'CodeBuddy Code',
  'Cortex Code',
  'Corust Agent',
  'Crow CLI',
  'Deep Agents',
  'Devin',
  'DimCode',
  'Dirac',
  'Factory Droid',
  'fast-agent',
  'GitLab Duo',
  'GLM Agent',
  'Harn',
  'Junie',
  'Kimchi',
  'Kiro',
  'MiniMax Code',
  'Minion Code',
  'Mistral Vibe',
  'Muse Code',
  'Nova',
  'pi',
  'Poolside',
  'Qoder CLI',
  'siGit Code',
  'Stakpak',
  'VT Code',
] as const

/** The agents whose build for this machine the daemon does not take, as it says why. */
const NOT_HERE = new Set(['Cursor', 'Stakpak', 'VT Code', 'Nova'])

function agentOf(name: string, at: number): RegistryAgentView {
  const id = must(harnessId(name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')))
  const unavailable = NOT_HERE.has(name)
    ? `${id} cannot be installed here: its darwin-aarch64 build has no checksum, so it is not used, and no npm package`
    : name === 'fast-agent'
      ? `${id} is only a Python package run by uvx, which resolves its dependencies when it runs with no pinned hash; localixd runs nothing unchecked, so install it yourself and add it to harnesses.toml`
      : null
  return {
    id,
    name,
    version: `1.${at}.0`,
    description: `${name}’s coding agent.`,
    icon: null,
    install: unavailable === null ? 'npm package, SHA-512 checked, run with node' : null,
    unavailable,
    added: false,
  }
}

export const REGISTRY_STORIES: Readonly<Record<string, (now: number) => Story>> = {
  'agents-registry-long': (now) => agentsStory(now, { available: NAMES.map(agentOf) }),
}
