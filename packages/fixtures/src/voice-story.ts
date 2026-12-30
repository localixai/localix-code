/**
 * The languages a computer can hear, in the states a person meets: none yet, one on its way, some
 * here, a download that failed. The packs and their sizes are real ones.
 */
import type { VoicePack, VoiceStand, VoiceView } from '@localix-code/contracts'

const PACKS: readonly (readonly [id: string, size: number, names: string])[] = [
  ['en-ru-uk', 33400935, 'English Russian Ukrainian'],
  ['en-es-it-pt', 32201841, 'English Spanish Italian Portuguese'],
  ['fr-de', 32274593, 'French German'],
  ['ar', 31288180, 'Arabic'],
  ['zh', 37248428, 'Chinese'],
  ['ja', 38764152, 'Japanese'],
  ['ko', 37771646, 'Korean'],
  ['pl-cs-sk', 31813763, 'Polish Czech Slovak'],
  ['tr-az', 31313496, 'Turkish Azerbaijani'],
  ['nl-sv-no-da-is-af', 38278216, 'Dutch Swedish Norwegian Danish Icelandic Afrikaans'],
  ['bg-sr-hr-bs-sl-mk', 36792910, 'Bulgarian Serbian Croatian Bosnian Slovenian Macedonian'],
  ['hi-mr-ur', 31845582, 'Hindi Marathi Urdu'],
]

const packs = (stands: Readonly<Record<string, VoiceStand>>): readonly VoicePack[] =>
  PACKS.map(([id, size, names]) => {
    const named = names.split(' ')
    const languages = id.split('-').map((code, at) => ({ code, name: named[at] ?? code }))
    return { id, size, languages, state: stands[id] ?? { at: 'absent' } }
  })

const READY = { at: 'ready' } as const
const FIRST = 'en-ru-uk'

/** What the computer answers aloud with, to download. */
const SPEECH = 58_999_327

export const VOICES = {
  none: {
    engine: { at: 'absent' },
    packs: packs({}),
    languages: [],
    microphone: true,
    speech: { size: SPEECH, state: { at: 'absent' } },
  },
  coming: {
    engine: { at: 'coming', got: 2_100_000, size: 4_000_000 },
    packs: packs({ [FIRST]: { at: 'coming', got: 14_200_000, size: 33_400_935 } }),
    languages: [],
    microphone: true,
    speech: { size: SPEECH, state: { at: 'coming', got: 21_000_000, size: SPEECH } },
  },
  ready: {
    engine: READY,
    packs: packs({ [FIRST]: READY }),
    languages: ['en', 'ru'],
    microphone: true,
    speech: { size: SPEECH, state: READY },
  },
  many: {
    engine: READY,
    packs: packs({
      [FIRST]: READY,
      'fr-de': { at: 'coming', got: 20_000_000, size: 32_274_593 },
      ja: { at: 'failed', why: 'offline' },
      'bg-sr-hr-bs-sl-mk': READY,
    }),
    languages: ['en', 'ru', 'sr'],
    microphone: true,
    speech: { size: SPEECH, state: { at: 'coming', got: 9_000_000, size: SPEECH } },
  },
} satisfies Readonly<Record<string, VoiceView>>
