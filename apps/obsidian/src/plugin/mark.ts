/**
 * The lab's mark as an icon of Obsidian's: its drawing put into the 100 by 100 box Obsidian draws
 * an icon in, whatever box the file has.
 */

/** An icon's content for `addIcon`, from an SVG file. */
export function iconOf(svg: string): string {
  const box = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? '0 0 100 100').split(/\s+/).map(Number)
  const [x = 0, y = 0, width = 100] = box
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
  return `<g fill="currentColor" transform="scale(${100 / width}) translate(${-x} ${-y})">${inner}</g>`
}
