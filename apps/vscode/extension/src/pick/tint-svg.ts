/**
 * One colour for a harness's SVG, so the native picker draws it like the editor's own icons
 * (light grey on a dark theme, dark grey on a light one) instead of in the brand's colours or in
 * black. Every fill and stroke that paints something takes the colour, `currentColor` included,
 * and the root gets it as its fill so shapes with no fill of their own (black by default) follow.
 */

/** The editor's default icon colours (`icon.foreground`) for light and dark themes. */
export const ICON_COLORS = { light: '#424242', dark: '#C5C5C5' } as const

const PAINTED_ATTR = /\b(fill|stroke)="(?!none")[^"]*"/g
const PAINTED_STYLE = /\b(fill|stroke)\s*:\s*(?!none\b)[^;"']+/g
const ROOT = /<svg\b([^>]*)>/

export function tintSvg(svg: string, color: string): string {
  const painted = svg
    .replace(PAINTED_ATTR, (_, prop: string) => `${prop}="${color}"`)
    .replace(PAINTED_STYLE, (_, prop: string) => `${prop}:${color}`)
  return painted.replace(ROOT, (whole, attrs: string) =>
    /\bfill=/.test(attrs) ? whole : `<svg${attrs} fill="${color}">`,
  )
}
