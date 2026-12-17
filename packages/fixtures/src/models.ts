/**
 * The models a real daemon offers, per harness, the size and shape they come in: Claude Code's
 * fourteen (`Claude …` names, a description each), Codex's ten (`6.2 Sol` …), OpenCode's
 * forty-three with `Provider/Model` names, Localix CLI's providers (OpenRouter's long list among
 * them) said by `ai.localix/provider`, and Antigravity's one. Each value is
 * `<harness>/<model>`, each group's id the harness's, as the daemon's model select has them.
 */
import type { Choices } from '@localix-code/contracts'

type Group = Choices['groups'][number]
type Value = Group['values'][number]

/** A value's description and the provider a harness says serves it, both none by default. */
interface More {
  readonly description?: string | null
  readonly provider?: Value['provider']
}

const value = (harness: string, id: string, name: string, more: More = {}): Value => ({
  value: `${harness}/${id}`,
  name,
  description: more.description ?? null,
  provider: more.provider ?? null,
})

/** OpenRouter's long list: a few names, each in versions. */
const ROUTED = ['Qwen4 35B-A3B', 'MiniMax-M4', 'Ergo 1.0', 'Kimi K3', 'GLM 5', 'Llama 5 70B']

const CLAUDE: readonly [string, string, string][] = [
  ['default', 'Default (recommended)', 'Opus 5.5 for up to half of usage, then Sonnet 5.5'],
  ['opus', 'Claude Opus 5.5', 'Most capable for complex work'],
  ['opus[1m]', 'Claude Opus 5.5 (1M context)', 'Opus for long sessions'],
  ['sonnet', 'Claude Sonnet 5.5', 'Smart and fast for everyday tasks'],
  ['sonnet[1m]', 'Claude Sonnet 5.5 (1M context)', 'Sonnet for long sessions'],
  ['haiku', 'Claude Haiku 5', 'Fastest for quick answers'],
  ['opusplan', 'Opus Plan', 'Opus while planning, Sonnet while building'],
  ['opus-5-1', 'Claude Opus 5.1', 'The previous Opus'],
  ['sonnet-5', 'Claude Sonnet 5', 'The previous Sonnet'],
  ['opus-4-8', 'Claude Opus 4.8', 'Legacy'],
  ['sonnet-4-8', 'Claude Sonnet 4.8', 'Legacy'],
  ['haiku-4-6', 'Claude Haiku 4.6', 'Legacy'],
  ['opus-4-6', 'Claude Opus 4.6', 'Legacy'],
  ['sonnet-4-6', 'Claude Sonnet 4.6', 'Legacy'],
]

const CODEX: readonly [string, string, string | null][] = [
  ['gpt-6.2-sol', '6.2 Sol', 'Frontier coding model'],
  ['gpt-6.2-sol-mini', '6.2 Sol Mini', 'Smaller, faster Sol'],
  ['gpt-6.2-terra', '6.2 Terra', 'Long-horizon agentic work'],
  ['gpt-6.1-sol', '6.1 Sol', null],
  ['gpt-6.1-terra', '6.1 Terra', null],
  ['gpt-6-codex', '6 Codex', 'Tuned for the Codex harness'],
  ['gpt-6-codex-mini', '6 Codex Mini', null],
  ['gpt-5.5', '5.5', null],
  ['gpt-5.5-mini', '5.5 Mini', null],
  ['o5', 'o5', 'Reasoning model'],
]

const OPENCODE: Readonly<Record<string, readonly string[]>> = {
  Google: [
    'Gemini 3.8 Flash',
    'Gemini 3.8 Flash Lite',
    'Gemini 3.1 Pro',
    'Gemma 4 31B',
    'Gemma 4 9B',
  ],
  Anthropic: [
    'Claude Opus 5.5',
    'Claude Sonnet 5.5',
    'Claude Haiku 5',
    'Claude Opus 5.1',
    'Claude Sonnet 5',
  ],
  OpenAI: ['GPT-6.2 Sol', 'GPT-6.2 Sol Mini', 'GPT-6.2 Terra', 'GPT-6.1 Sol', 'o5', 'o5 Mini'],
  DeepSeek: ['DeepSeek V4.1', 'DeepSeek V4.1 Flash', 'DeepSeek R3'],
  Mistral: ['Devstral 3', 'Mistral Large 4', 'Codestral 3', 'Magistral 2'],
  xAI: ['Grok 5', 'Grok 5 Fast', 'Grok Code 2'],
  Groq: ['Kimi K3', 'Llama 5 70B', 'Qwen 4 Coder'],
  OpenRouter: ['Nemotron 3.5 Super', 'Qwen 4 Max', 'GLM 5', 'MiniMax M3', 'Kimi K3 Thinking'],
  'OpenCode Zen': [
    'Big Pickle',
    'Grok Code 2',
    'Sonic 2',
    'Qwen 4 Coder',
    'Claude Sonnet 5.5',
    'GPT-6.2 Sol',
    'Kimi K3',
    'GLM 5',
    'Code Supernova',
  ],
}

/** Localix CLI's providers as it groups them; OpenRouter's list is long, as it is for real. */
const LOCALIX: Readonly<Record<string, readonly string[]>> = {
  OpenAI: [
    'GPT-6.2 Sol',
    'GPT-6.2 Sol Mini',
    'GPT-6.2 Astra',
    'GPT-6.2 Terra',
    'GPT-6.1 Sol',
    'o5',
  ],
  Anthropic: ['Claude Fable 5.2', 'Claude Opus 5.5', 'Claude Sonnet 5.5', 'Claude Haiku 5.5'],
  Google: ['Gemini 4 Neon', 'Gemini 4 Carbon', 'Gemini 3.8 Flash', 'Gemini 3.1 Pro'],
  OpenRouter: Array.from({ length: 120 }, (_, index) => {
    const name = ROUTED[index % ROUTED.length] ?? 'Model'
    return index < ROUTED.length ? name : `${name} v${Math.floor(index / ROUTED.length)}`
  }),
  DeepSeek: ['DeepSeek V4.1 Flash', 'DeepSeek V4 Pro'],
  'Moonshot AI': ['Kimi K3.1 Pro', 'Kimi K3.1 Pro Highspeed', 'Kimi K3'],
  'Z.AI': ['GLM-5.4', 'GLM-5.3', 'GLM-5.3-Flash'],
}

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9.]+/g, '-')

export const GROUPS: readonly Group[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    values: CLAUDE.map(([id, name, about]) => value('claude', id, name, { description: about })),
  },
  {
    id: 'codex',
    name: 'Codex',
    values: CODEX.map(([id, name, about]) => value('codex', id, name, { description: about })),
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    values: Object.entries(OPENCODE).flatMap(([provider, names]) =>
      names.map((name) =>
        value('opencode', `${slug(provider)}/${slug(name)}`, `${provider}/${name}`),
      ),
    ),
  },
  {
    id: 'localix-cli',
    name: 'Localix CLI',
    values: Object.entries(LOCALIX).flatMap(([provider, names]) =>
      names.map((model) =>
        value('localix-cli', `${slug(provider)}/${slug(model)}`, `${provider} · ${model}`, {
          provider: { name: provider, model },
        }),
      ),
    ),
  },
  {
    id: 'antigravity-acp',
    name: 'Antigravity',
    values: [
      value('antigravity-acp', 'gemini-3.1-pro', 'Gemini 3.1 Pro', {
        description: 'Deep reasoning and coding',
      }),
      value('antigravity-acp', 'gemini-3.8-flash', 'Gemini 3.8 Flash', {
        description: 'Fast everyday coding',
      }),
    ],
  },
]

/** The harness a model value belongs to: the id of the group that offers it. */
export const harnessOf = (model: string): string | null =>
  GROUPS.find((group) => group.values.some((entry) => entry.value === model))?.id ?? null
