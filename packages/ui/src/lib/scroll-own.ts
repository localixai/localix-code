/**
 * Brings a row into sight by scrolling its own list and nothing else. The browser's
 * `scrollIntoView` scrolls every box around it too, one that only clips among them, so a row in a
 * page still on its way across the screen would pull the page to its place in one frame.
 */

const inside = (at: number, size: number, room: number, now: number): number =>
  at < now ? at : at + size > now + room ? at + size - room : now

/** Scrolls `list` up or down so `row` shows: to its middle, or as little as is needed. */
export function showRow(list: HTMLElement, row: Element, place: 'middle' | 'nearest'): void {
  const box = row.getBoundingClientRect()
  const at = box.top - list.getBoundingClientRect().top + list.scrollTop
  list.scrollTop =
    place === 'middle'
      ? at - (list.clientHeight - box.height) / 2
      : inside(at, box.height, list.clientHeight, list.scrollTop)
}

/** Scrolls `strip` sideways so `item` stands in its middle, or as little as is needed. */
export function showAcross(strip: HTMLElement, item: Element, place: 'middle' | 'nearest'): void {
  const box = item.getBoundingClientRect()
  const at = box.left - strip.getBoundingClientRect().left + strip.scrollLeft
  strip.scrollLeft =
    place === 'middle'
      ? at - (strip.clientWidth - box.width) / 2
      : inside(at, box.width, strip.clientWidth, strip.scrollLeft)
}
