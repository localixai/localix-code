/**
 * A command of the app's own menu by its name, as the app itself calls it: whatever app it is and whatever language it is in,
 * its menu is the list. Only the whole name counts, and only one command that can be chosen now has it. What people call by
 * another word (a window a page, `nativeLike`) counts too, once nothing there has the very name. Pure.
 */
import { bare, namesIn } from '../voice/spoken-words.ts'
import type { MenuCommand } from './spot-port.ts'

/** What parts the menus above a command, as it is shown. */
export const pathOf = ({ path }: Pick<MenuCommand, 'path'>): string => path.join(' › ')

/** The one that is meant: by its name, or, where several have that, by the menu it stands in said before it ("Font Bold").
 *  Null, none is for sure. */
export function nativeIn(text: string, commands: readonly MenuCommand[]): MenuCommand | null {
  for (const said of namesIn(text)) {
    const called = (words: number) =>
      commands.filter(({ on, path }) => on && bare(path.slice(-words).join(' ')) === said)
    const [one, ...more] = called(1)
    if (one !== undefined) return more.length === 0 ? one : null
    const [under, ...others] = called(2)
    if (under !== undefined && others.length === 0) return under
  }
  return null
}

/** Words said for one another, each as one of many; the first stands for all of its line. */
const SAME: readonly (readonly string[])[] = [
  ['window', 'page', 'tab'],
  ['private', 'incognito', 'inprivate'],
  ['setting', 'preference', 'option'],
  ['picture', 'image', 'photo'],
  ['folder', 'directory'],
  ['file', 'document'],
]

const MEANS = new Map(SAME.flatMap(([first = '', ...rest]) => rest.map((word) => [word, first])))

/** Words that name nothing. */
const LITTLE = new Set(['a', 'an', 'the', 'this', 'my'])

/** "Open a private window", "create a new folder": a new one, as menus have it. A file that is opened is an old one. */
const MAKES =
  /^(?:(?:open|create|make|start) (?:up )?(?:a )?new |(?:create|make) an? |open (?:up )?an? (?=.*(?:window|page|tab)s?$))/u

/** One of many: a voice hears "windows" for "window". */
const one = (word: string): string => word.replace(/(?<=\p{L}{3}[^s])s$/u, '')

const meant = (name: string): string =>
  name
    .split(' ')
    .filter((word) => !LITTLE.has(word))
    .map((word) => MEANS.get(one(word)) ?? one(word))
    .join(' ')

/** The one command that is meant by other words than its name; null, none is, or more than one may be. */
export function nativeLike(text: string, commands: readonly MenuCommand[]): MenuCommand | null {
  const said = new Set(namesIn(text).map((name) => meant(name.replace(MAKES, 'new '))))
  const [only, ...more] = commands.filter(
    ({ on, path }) => on && said.has(meant(bare(path.at(-1) ?? ''))),
  )
  return only !== undefined && more.length === 0 ? only : null
}
