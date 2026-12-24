/**
 * Obsidian's theme brought into the frame: every variable `theme.css` names, as the window around
 * the frame computes it now, set on the page's root, and whether the theme is light or dark. The
 * sheet is the one list of them.
 */
import theme from './theme.css?raw'

/** The variables of Obsidian's a sheet reads: all but the chat's own. */
const hostVariables = (sheet: string): readonly string[] => [
  ...new Set(Array.from(sheet.matchAll(/var\(\s*(--(?!lx-)[\w-]+)/g), ([, name]) => name ?? '')),
]

const NAMES = hostVariables(theme)

/** Dresses `page` as `around`, the document the frame is in. */
export function dress(page: HTMLElement, around: Document): void {
  const style = getComputedStyle(around.body)
  for (const name of NAMES) {
    const value = style.getPropertyValue(name).trim()
    if (value === '') page.style.removeProperty(name)
    else page.style.setProperty(name, value)
  }
  page.dataset['appearance'] = around.body.classList.contains('theme-light') ? 'light' : 'dark'
}
