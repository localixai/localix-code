/**
 * The checks across a frame's parts, measured in the page as `geometry.ts`'s are (each a function
 * the browser runs alone over the part it is given, one line per fault): a short word broken over
 * lines (a box too narrow for its words, as a label squeezed to a column of letters), rows of one
 * list whose like parts stand in different places, and an element two classes each lay out their
 * own way (two owners of one thing: the rule that wins is the stylesheet's order, not a design).
 */
// The browser runs each exported function alone, so the helpers it uses must live inside it.
// oxlint-disable unicorn/consistent-function-scoping

/**
 * A word of up to 14 letters or digits drawn over more than one line, in a run of at most 24
 * characters with no space (longer runs, addresses and paths, may break anywhere). Code keeps its
 * own breaks.
 */
export function brokenWords(scope: string): string[] {
  const frame = document.querySelector(scope)
  if (frame === null) return ['no frame']
  const out: string[] = []
  const walker = document.createTreeWalker(frame, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const holder = node.parentElement
    if (holder === null || holder.closest('pre, textarea, .lx-sr') !== null) continue
    if (getComputedStyle(holder).hyphens === 'auto') continue
    // A long run with no space (an address, a path) may break anywhere; a word of a sentence not.
    const runs = [...(node.textContent ?? '').matchAll(/\S+/g)].filter((run) => run[0].length <= 24)
    const words = runs.flatMap((run) =>
      [...run[0].matchAll(/[\p{L}\p{N}]{2,14}/gu)].map((word) => ({
        text: word[0],
        at: run.index + word.index,
      })),
    )
    for (const word of words) {
      range.setStart(node, word.at)
      range.setEnd(node, word.at + word.text.length)
      const tops = new Set(Array.from(range.getClientRects(), (line) => Math.round(line.top)))
      if (tops.size > 1) {
        out.push(
          `"${word.text}" over ${tops.size} lines in ${holder.tagName.toLowerCase()}.${holder.className}`,
        )
        break
      }
    }
  }
  return out
}

/**
 * Rows of one list (children of one box alike by their tag and class, each laid out by flex or
 * grid, under a list's role or none) whose like parts stand in different places.
 * A part is a child laid out by its parent's flex or grid, named by its path of classes from the
 * row; across the rows it holds one place when its start, its end, its middle or its gap from the
 * part before it is the same in each (to a pixel), across and down alike. One row's actions under
 * its words while the next row's stand beside them is caught; names of different lengths are not.
 */
export function rowsDisagree(scope: string): string[] {
  const frame = document.querySelector(scope)
  if (frame === null) return ['no frame']
  type Place = Readonly<Record<'l' | 'r' | 'cx' | 'gx' | 't' | 'b' | 'cy' | 'gy', number>>
  const shows = (node: Element) => {
    const box = node.getBoundingClientRect()
    const style = getComputedStyle(node)
    return box.width > 0 && box.height > 0 && style.display !== 'none'
  }
  const placeOf = (child: Element, parent: Element, before: Element | null): Place => {
    const c = child.getBoundingClientRect()
    const p = parent.getBoundingClientRect()
    const q = before?.getBoundingClientRect() ?? p
    return {
      l: c.left - p.left,
      r: p.right - c.right,
      cx: (c.left + c.right - p.left - p.right) / 2,
      gx: c.left - q.right,
      t: c.top - p.top,
      b: p.bottom - c.bottom,
      cy: (c.top + c.bottom - p.top - p.bottom) / 2,
      gy: c.top - q.bottom,
    }
  }
  const parts = (row: Element, path: string, depth: number, into: Map<string, Place>) => {
    const display = getComputedStyle(row).display
    const laid = display.includes('flex') || display.includes('grid')
    let before: Element | null = null
    const seen = new Map<string, number>()
    for (const child of Array.from(row.children)) {
      if (!shows(child)) continue
      const position = getComputedStyle(child).position
      if (position === 'absolute' || position === 'fixed') continue
      // Like parts side by side are told apart by their order: the second of two words is not
      // the only one of the next row.
      const name = `${child.tagName.toLowerCase()}.${child.className}`
      const nth = (seen.get(name) ?? 0) + 1
      seen.set(name, nth)
      const key = `${path} > ${name}${nth > 1 ? `:${nth}` : ''}`
      if (laid) into.set(key, placeOf(child, row, before))
      if (depth < 3) parts(child, key, depth + 1, into)
      before = child
    }
  }
  const same = (values: readonly number[]) => Math.max(...values) - Math.min(...values) <= 1
  const out: string[] = []
  // Rows are any like children laid out by flex or grid, under a list's role or a plain box.
  const laidOut = (node: Element) => /flex|grid/.test(getComputedStyle(node).display)
  for (const list of [frame, ...Array.from(frame.querySelectorAll('*'))]) {
    const kinds = new Map<string, Element[]>()
    for (const row of Array.from(list.children).filter((each) => shows(each) && laidOut(each))) {
      // Rows of one kind are alike in what they hold too: a button with a glyph and one with
      // words alone are two kinds, not two rows that disagree.
      const holds = Array.from(row.children, (part) => `${part.tagName}.${part.className}`)
      const kind = `${row.tagName}.${row.className}|${holds.join(',')}`
      kinds.set(kind, [...(kinds.get(kind) ?? []), row])
    }
    for (const rows of kinds.values()) {
      if (rows.length < 2) continue
      const placed = rows.map((row) => {
        const into = new Map<string, Place>()
        parts(row, '', 0, into)
        return into
      })
      const keys = new Set(placed.flatMap((each) => [...each.keys()]))
      for (const key of keys) {
        const found = placed.flatMap((each) => each.get(key) ?? [])
        if (found.length < 2) continue
        const across = (['l', 'r', 'cx', 'gx'] as const).some((k) => same(found.map((p) => p[k])))
        const down = (['t', 'b', 'cy', 'gy'] as const).some((k) => same(found.map((p) => p[k])))
        if (across && down) continue
        const said = (k: 'l' | 't') => found.map((p) => Math.round(p[k])).join('/')
        out.push(
          `${list.tagName.toLowerCase()}.${list.className}${key}: left ${said('l')}, top ${said('t')}`,
        )
      }
    }
  }
  return out
}

/**
 * An element carrying two of the ui's classes (`lx-`, and the Markdown's `fd-`) whose own plain
 * rules (the class alone, as `one-owner.test.ts` names them) both set one property of its layout,
 * to different values. A class and its own variant (`lx-button` and `lx-button-ink`) are one owner.
 */
export function twoOwners(scope: string): string[] {
  const frame = document.querySelector(scope)
  if (frame === null) return ['no frame']
  const LAYOUT = new Set([
    'display',
    'position',
    'width',
    'height',
    'min-width',
    'min-height',
    'max-width',
    'max-height',
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'margin-top',
    'margin-right',
    'margin-bottom',
    'margin-left',
    'row-gap',
    'column-gap',
    'grid-template-columns',
    'grid-template-rows',
    'flex-direction',
    'flex-wrap',
    'align-items',
    'justify-content',
    'justify-items',
    'font-size',
    'line-height',
    'overflow-x',
    'overflow-y',
  ])
  const own = new Map<string, Map<string, string>>()
  const read = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSMediaRule && !matchMedia(rule.conditionText).matches) continue
      if (rule instanceof CSSStyleRule) {
        const name = /^\.((?:lx|fd)-[a-z0-9-]+)$/.exec(rule.selectorText)?.[1]
        if (name === undefined) continue
        const props = own.get(name) ?? new Map<string, string>()
        for (const prop of Array.from(rule.style))
          if (LAYOUT.has(prop)) props.set(prop, rule.style.getPropertyValue(prop))
        own.set(name, props)
      } else if ('cssRules' in rule) read((rule as CSSGroupingRule).cssRules)
    }
  }
  for (const sheet of Array.from(document.styleSheets)) read(sheet.cssRules)
  /** What two classes both set, each its own way; nothing for a class and its own variant. */
  const clash = (a: string, b: string): string[] => {
    if (a.startsWith(`${b}-`) || b.startsWith(`${a}-`)) return []
    return [...(own.get(a) ?? [])].flatMap(([prop, value]) => {
      const other = own.get(b)?.get(prop)
      return other === undefined || other === value
        ? []
        : [`.${a} and .${b} both set ${prop} (${value} / ${other})`]
    })
  }
  const out: string[] = []
  for (const node of Array.from(frame.querySelectorAll('[class]'))) {
    const names = Array.from(node.classList).filter((name) => own.has(name))
    const pairs = names.flatMap((a, i) => names.slice(i + 1).map((b) => [a, b] as const))
    for (const said of pairs.flatMap(([a, b]) => clash(a, b)))
      out.push(`${node.tagName.toLowerCase()}.${node.className}: ${said}`)
  }
  return [...new Set(out)]
}

/**
 * A part a scroller squeezed: a child of a flex container that scrolls along its own direction,
 * drawn smaller there than it is when kept from shrinking. A scroller's parts keep their size and
 * the scroller scrolls; a part that shrinks instead cuts what it holds (a field squeezed below its
 * line when the window is short). Each part is measured as it is and kept whole, then put back.
 */
export function squeezed(scope: string): string[] {
  const frame = document.querySelector(scope)
  if (frame === null) return ['no frame']
  const scrolls = (overflow: string) => overflow === 'auto' || overflow === 'scroll'
  /** The size along the scroller's direction now, and kept from shrinking. */
  const sizes = (child: HTMLElement, down: boolean): readonly [number, number] => {
    const along = () => (down ? child.offsetHeight : child.offsetWidth)
    const now = along()
    const before = child.style.flexShrink
    child.style.flexShrink = '0'
    const whole = along()
    child.style.flexShrink = before
    return [now, whole]
  }
  const out: string[] = []
  for (const parent of Array.from(frame.querySelectorAll<HTMLElement>('*'))) {
    const style = getComputedStyle(parent)
    if (!style.display.includes('flex')) continue
    const down = style.flexDirection.startsWith('column')
    if (!scrolls(down ? style.overflowY : style.overflowX)) continue
    for (const child of Array.from(parent.children)) {
      if (!(child instanceof HTMLElement) || child.offsetParent === null) continue
      if (getComputedStyle(child).flexShrink === '0') continue
      const [now, whole] = sizes(child, down)
      if (whole - now > 0.5)
        out.push(
          `${child.tagName.toLowerCase()}.${child.className} in ${parent.className} ${now}px of ${whole}px`,
        )
    }
  }
  return out
}
