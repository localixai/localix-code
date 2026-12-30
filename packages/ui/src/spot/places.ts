/**
 * What an app or a site is for, by its id or its host: the same empty field asks for a reply in a
 * chat and for a command in a terminal. An app that is not here is no failure: its place is then
 * read off its controls (`kind-of.ts`).
 */
import type { Place } from './place-kinds.ts'
import { APPS } from './place-names.ts'
import { SITES } from './place-sites.ts'
import type { Spot } from './spot.ts'

const PLACE_OF_APP = new Map(
  Object.entries(APPS).flatMap(([place, ids]) => ids.map((id) => [id, place as Place] as const)),
)

function placeOfApp(id: string): Place | null {
  const known = PLACE_OF_APP.get(id)
  if (known !== undefined) return known
  // A maker's whole family is named once, by a star at its end.
  for (const [each, place] of PLACE_OF_APP)
    if (each.endsWith('*') && id.startsWith(each.slice(0, -1))) return place
  return null
}

/** The system's own settings, where any change is the person's to allow. */
export const isSettings = (app: Spot['app']): boolean => placeOfApp(app.id) === 'settings'

function placeOfSite(address: string): Place | null {
  if (!URL.canParse(address)) return null
  const { host, pathname } = new URL(address)
  const at = `${host}${pathname}`
  const found = SITES.find(([site]) => {
    const [name = '', ...path] = site.split('/')
    const named = host === name || host.endsWith(`.${name}`)
    return named && (path.length === 0 || at.slice(at.indexOf(name)).startsWith(site))
  })
  return found?.[1] ?? null
}

/** What a field calls itself, where neither its app nor its site is known. */
const FIELDS: readonly (readonly [named: RegExp, place: Place])[] = [
  [/comment|review|feedback/iu, 'thread'],
  [/repl(y|ies)|message|chat/iu, 'chat'],
]

function placeOfField([nearest]: Spot['path']): Place | null {
  if (nearest === undefined || !nearest.can.includes('write')) return null
  return FIELDS.find(([named]) => named.test(nearest.name))?.[1] ?? null
}

/** What the place is for: the site's word before a browser's, which holds them all. */
export function placeOf({
  app,
  window,
  path,
}: Pick<Spot, 'app' | 'window' | 'path'>): Place | null {
  const own = placeOfApp(app.id)
  // A browser's own word is the last: it says only that there is a page.
  if (own !== null && own !== 'browser') return own
  const site = window.address === null ? null : placeOfSite(window.address)
  return site ?? placeOfField(path) ?? own
}
