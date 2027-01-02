/**
 * What localixd says there is to hear and to speak with, read into what the pages are shown. Pure.
 */
import type { VoiceView } from '@localix-code/contracts'
import { VOICE_FAULTS } from '@localix-code/contracts'

import type { Obj } from './wire.ts'
import { bool, list, num, obj, str, strings } from './wire.ts'

/** How a download stands; one a newer localixd says another way is not here. */
function standOf(value: unknown): VoiceView['engine'] {
  const said = obj(value)
  const at = str(said, 'at')
  const why = str(said, 'why')
  const read: Readonly<Record<string, VoiceView['engine']>> = {
    coming: { at: 'coming', got: num(said, 'got') ?? 0, size: num(said, 'size') ?? 1 },
    ready: { at: 'ready' },
    failed: { at: 'failed', why: VOICE_FAULTS.find((fault) => fault === why) ?? 'broken' },
  }
  return read[at ?? ''] ?? { at: 'absent' }
}

function modelOf(said: Obj | null): VoiceView['hears'] {
  const [name, maker] = [str(said, 'name'), str(said, 'maker')]
  const [license, page] = [str(said, 'license'), str(said, 'page')]
  // The page becomes a link: an address of the web, or nothing.
  if (name === null || maker === null || license === null || !page?.startsWith('https://'))
    return null
  return { name, maker, license, page }
}

const speechOf = (said: Obj | null): VoiceView['speech'] =>
  said === null
    ? null
    : {
        size: num(said, 'size') ?? 0,
        state: standOf(said['state']),
        languages: strings(said, 'languages'),
        model: modelOf(obj(said['model'])),
      }

/** All of it; null, this localixd cannot hear. */
export function voiceOf(body: Obj | null): VoiceView | null {
  if (body === null || !Array.isArray(body['packs'])) return null
  return {
    engine: standOf(body['engine']),
    packs: list(body, 'packs').flatMap((pack) => {
      const id = str(pack, 'id')
      const languages = list(pack, 'languages').flatMap((each) => {
        const [code, name] = [str(each, 'code'), str(each, 'name')]
        return code === null || name === null ? [] : [{ code, name }]
      })
      const size = num(pack, 'size') ?? 0
      return id === null ? [] : [{ id, languages, size, state: standOf(pack['state']) }]
    }),
    languages: strings(body, 'languages'),
    microphone: bool(body, 'microphone') === true,
    speech: speechOf(obj(body['speech'])),
    hears: modelOf(obj(body['hears'])),
  }
}
