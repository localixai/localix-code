/**
 * A command of the app's own menu by its name, as the app itself calls it: whatever app it is and whatever language it is in,
 * its menu is the list. Only the whole name counts, and only one command that can be chosen now has it. Pure.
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
