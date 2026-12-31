/**
 * The text of the chip that goes with a message of the window over other apps (`brief.ts`), written
 * as the message goes: what its button wants seen of the app is asked of the shell then, and what
 * the session has seen already is not said to it again.
 */
import type { DraftPart, SessionId } from '@localix-code/contracts'

import type { PageStore } from '../page/store.ts'
import { preferences } from '../lib/preferences.ts'
import { languageName, targetOf } from '../wing/language.ts'
import type { Seen } from './brief.ts'
import { briefOf, isWritten } from './brief.ts'
import type { Deed, Sight } from './deed.ts'
import type { DeedId } from './deeds.ts'
import { DEEDS } from './deeds.ts'
import { IDEA_ASK } from './idea.ts'
import { isSameApp } from './spot-kept.ts'
import { ALOUD_ASK, isHeardAloud } from '../voice/aloud-ask.ts'
import type { SpotPort, SpotShot } from './spot-port.ts'
import type { SpotState } from './spot-state.ts'
import type { Spot } from './spot.ts'

export const deedOf = (at: string): Deed | null => (at in DEEDS ? DEEDS[at as DeedId] : null)

/** What the person is told where a picture was wanted; null: the message goes, with it or without. */
export const PICTURED: { readonly [K in SpotShot['kind']]: string | null } = {
  shot: null,
  unseen: null,
  sees: 'Allow Localix Wing to see other apps, then press it again.',
}

/** The picture as a part of the message, if one was taken. */
export const pictureOf = (shot: SpotShot | null): readonly DraftPart[] =>
  shot !== null && 'data' in shot
    ? [{ kind: 'image', mime: shot.mime, data: shot.data, name: null }]
    : []

const READS: { readonly [S in Sight]: (port: SpotPort, desk: number) => Promise<Seen> } = {
  spot: () => Promise.resolve({}),
  window: async (port, desk) => ({ around: await port.around(desk) }),
  controls: async (port, desk) => ({ around: await port.around(desk) }),
  picture: async (port, desk) => ({ around: await port.around(desk) }),
  commands: async (port, desk) => ({ commands: await port.commands(desk) }),
}

/** What a deed sees; an app that cannot be read further leaves what the look has. */
const seenBy = (port: SpotPort, desk: number, sight: Sight): Promise<Seen> =>
  READS[sight](port, desk).catch((error: unknown) => {
    port.warn(`the app could not be read further: ${String(error)}`)
    return {}
  })

const filesOf = async (port: SpotPort, project: string): Promise<Seen> => {
  try {
    return { files: await port.files(project) }
  } catch (error) {
    port.warn(`the project's files could not be listed: ${String(error)}`)
    return {}
  }
}

/** A thought for the project is looked for only where there is something to read. */
const keepsIdeas = ({ now }: SpotState, deed: Deed | null): boolean =>
  preferences().keepIdeas && (now?.project ?? null) !== null && deed?.sees !== 'spot'

/** Whether an idea in the answer was asked for: one that comes by itself is written nowhere. */
export function wantsIdea(state: SpotState): boolean {
  const deed = state.asked === null ? null : deedOf(state.asked)
  return deed?.gives === 'keeps' || keepsIdeas(state, deed)
}

/** `languages`: the person's, their own first. */
export function spotViews(
  port: SpotPort,
  languages: () => readonly string[],
  store: Pick<PageStore, 'snapshot'>,
  /** The apps that talk is and was in. */
  placesOf: (session: SessionId) => readonly { readonly app: Spot['app'] }[],
) {
  /** The sessions that were told their part, and what each last saw of the app. */
  const briefed = new Map<string, string>()
  /** Those that were told the names of the project's files. */
  const listed = new Set<string>()
  const files = async ({ session, now }: SpotState, deed: Deed | null): Promise<Seen> => {
    const project = now?.project ?? null
    if (project === null || session === null || listed.has(session)) return {}
    if (deed !== null && !isWritten(deed)) return {}
    listed.add(session)
    return filesOf(port, project)
  }
  return async (state: SpotState, at: string): Promise<string | null> => {
    const { look, desk, session } = state
    if (look === null || desk === null) return null
    const deed = deedOf(at)
    const [seen, names] = await Promise.all([
      seenBy(port, desk, deed?.sees ?? 'window'),
      files(state, deed),
    ])
    const all = languages()
    const own = all[0] ?? 'en'
    const into = targetOf(look.text, { chosen: preferences().translateInto, own: all })
    const last = session === null ? undefined : briefed.get(session)
    const sees = JSON.stringify(seen)
    if (session !== null) briefed.set(session, sees)
    const brief = briefOf({
      look,
      seen: { ...(last === sees ? {} : seen), ...names },
      deed,
      into: at === 'translate' ? languageName(into) : null,
      own: new Intl.DisplayNames(['en'], { type: 'language' }).of(own) ?? own,
      again: last !== undefined,
      been: (session === null ? [] : placesOf(session)).flatMap(({ app }) =>
        isSameApp(app, look.spot.app) ? [] : [app.name],
      ),
    })
    const asks = [
      ...(keepsIdeas(state, deed) ? [IDEA_ASK] : []),
      ...(isHeardAloud(session, store.snapshot().view.voice) ? [ALOUD_ASK] : []),
    ]
    return [brief, ...asks].join('\n\n')
  }
}
