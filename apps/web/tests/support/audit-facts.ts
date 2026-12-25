/**
 * What the design audit measures in a page (`tests/preview/audit.e2e.test.ts`), each a function
 * the browser runs alone over every element in sight, returning raw facts the report counts
 * across scenes: the type in use, spacing off the grid, corners, colours that are no token,
 * every look a control of one role takes, left edges that miss by a hair, and motion. It
 * measures, never fixes; the counts are the list of work.
 */
// The browser runs each exported function alone, so the helpers it uses must live inside it.
// oxlint-disable unicorn/consistent-function-scoping

export interface Fact {
  /** What is counted: a font pair, a corner, a colour, a control's look… */
  readonly k: string
  /** Where it was seen: the element's path and its words. */
  readonly at: string
}

/** Text in use: size/line weight, and text under 11px. */
export function typeFacts(): Fact[] {
  const out: Fact[] = []
  for (const node of Array.from(document.body.querySelectorAll<HTMLElement>('*'))) {
    const own = Array.from(node.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim())
    if (!own || !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const style = getComputedStyle(node)
    const line =
      style.lineHeight === 'normal' ? 'normal' : `${Math.round(parseFloat(style.lineHeight))}`
    const size = Math.round(parseFloat(style.fontSize) * 10) / 10
    const words = (node.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 24)
    const at = `${node.tagName.toLowerCase()}.${(node.getAttribute('class') ?? '').split(' ')[0]} «${words}»`
    out.push({ k: `${size}/${line} ${style.fontWeight}`, at })
    if (size < 11) out.push({ k: `small ${size}px`, at })
  }
  return out
}

/** Padding, gaps and margins: every value, and those off the 2px grid. */
export function spaceFacts(): Fact[] {
  const out: Fact[] = []
  for (const node of Array.from(document.body.querySelectorAll<HTMLElement>('*'))) {
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const style = getComputedStyle(node)
    if (style.display.startsWith('inline') || node.matches('svg, img, svg *')) continue
    const sides: [string, string][] = [
      ['padding-top', style.paddingTop],
      ['padding-left', style.paddingLeft],
      ['gap', style.rowGap],
      ['gap', style.columnGap],
      ['margin-top', style.marginTop],
    ]
    for (const [prop, value] of sides) {
      const n = parseFloat(value)
      if (!n || Number.isNaN(n)) continue
      const at = `${node.tagName.toLowerCase()}.${(node.getAttribute('class') ?? '').split(' ')[0]}`
      out.push({ k: `${prop} ${Math.round(n * 10) / 10}`, at })
      if (Math.abs(n) % 2 > 0.05 && Math.abs(n) > 1.5)
        out.push({ k: `off-grid ${prop} ${n}px`, at })
    }
  }
  return out
}

/** The colours the `--lx-*` tokens hold now, as the canvas writes them. */
export function tokenColours(): string[] {
  const canvas = document.createElement('canvas').getContext('2d')
  const root = getComputedStyle(document.documentElement)
  const out = new Set<string>(['rgba(0, 0, 0, 0)', '#000000', '#ffffff'])
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    for (const rule of Array.from(rules)) {
      const style = (rule as CSSStyleRule).style
      if (style === undefined || canvas === null) continue
      for (const name of Array.from(style).filter((p) => p.startsWith('--lx-'))) {
        canvas.fillStyle = '#000'
        canvas.fillStyle = root.getPropertyValue(name).trim()
        out.add(canvas.fillStyle)
      }
    }
  }
  return [...out]
}

/** Corners of what is drawn (a fill or a border), and colours that are none of `tokens`. */
export function surfaceFacts(tokens: readonly string[]): Fact[] {
  const canvas = document.createElement('canvas').getContext('2d')
  const known = new Set(tokens)
  const token = (colour: string): boolean => {
    if (canvas === null) return true
    canvas.fillStyle = '#000'
    canvas.fillStyle = colour
    return known.has(canvas.fillStyle)
  }
  const out: Fact[] = []
  for (const node of Array.from(document.body.querySelectorAll<HTMLElement>('*'))) {
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    if (node.closest('svg')) continue
    const style = getComputedStyle(node)
    const at = `${node.tagName.toLowerCase()}.${(node.getAttribute('class') ?? '').split(' ')[0]}`
    const filled = style.backgroundColor !== 'rgba(0, 0, 0, 0)'
    const framed = parseFloat(style.borderTopWidth) > 0
    const corner = Math.round(parseFloat(style.borderTopLeftRadius))
    if (corner > 0 && (filled || framed)) out.push({ k: `corner ${corner}px`, at })
    if (filled && !token(style.backgroundColor))
      out.push({ k: `fill ${style.backgroundColor}`, at })
    if (framed && !token(style.borderTopColor))
      out.push({ k: `border ${style.borderTopColor}`, at })
  }
  return out
}

/** Every look a control takes, by its role: height, corner, type, padding, fill and frame. */
export function controlFacts(): Fact[] {
  const out: Fact[] = []
  const roles =
    'button, a[href], [role=button], [role=tab], [role^=menuitem], input, select, textarea'
  for (const node of Array.from(document.body.querySelectorAll<HTMLElement>(roles))) {
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const style = getComputedStyle(node)
    const box = node.getBoundingClientRect()
    const words = (node.textContent ?? '').replace(/\s+/g, ' ').trim()
    const role = node.matches('[role=tab]')
      ? 'tab'
      : node.matches('[role^=menuitem]')
        ? 'menu row'
        : node.matches('input, select, textarea')
          ? 'field'
          : words === ''
            ? 'icon'
            : 'button'
    const fill = style.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'bare' : 'filled'
    const frame = parseFloat(style.borderTopWidth) > 0 ? '+frame' : ''
    const look = `h${Math.round(box.height)} r${Math.round(parseFloat(style.borderTopLeftRadius))} ${Math.round(parseFloat(style.fontSize))}/${style.fontWeight} ${fill}${frame}`
    out.push({
      k: `${role}: ${look}`,
      at: `${node.tagName.toLowerCase()} «${words.slice(0, 24) || node.getAttribute('aria-label') || ''}»`,
    })
  }
  return out
}

/** Stacked siblings whose left edges miss each other by 1–3px: a slip, not a design. */
export function edgeFacts(): Fact[] {
  const out: Fact[] = []
  for (const parent of Array.from(document.body.querySelectorAll<HTMLElement>('*'))) {
    const style = getComputedStyle(parent)
    const column = style.display.includes('flex')
      ? style.flexDirection.startsWith('column')
      : style.display === 'block'
    if (!column || /center|end/.test(style.alignItems) || style.textAlign === 'center') continue
    const kids = Array.from(parent.children).filter((kid) => {
      const k = getComputedStyle(kid)
      return !k.display.startsWith('inline') && k.position !== 'absolute' && k.position !== 'fixed'
    })
    const lefts = kids.map((kid) => kid.getBoundingClientRect().left)
    for (let i = 1; i < lefts.length; i += 1) {
      const dx = Math.abs((lefts[i] ?? 0) - (lefts[i - 1] ?? 0))
      const kid = kids[i]
      if (dx >= 0.9 && dx <= 3.1 && kid !== undefined)
        out.push({
          k: `${Math.round(dx * 10) / 10}px`,
          at: `${kid.tagName.toLowerCase()}.${(kid.getAttribute('class') ?? '').split(' ')[0]}`,
        })
    }
  }
  return out
}

/** Transitions and animations: property, duration and curve; a layout property is a fault. */
export function motionFacts(): Fact[] {
  const out: Fact[] = []
  const layout = /^(width|height|top|left|right|bottom|margin|padding|all)/
  for (const node of Array.from(document.body.querySelectorAll<HTMLElement>('*'))) {
    const style = getComputedStyle(node)
    const at = `${node.tagName.toLowerCase()}.${(node.getAttribute('class') ?? '').split(' ')[0]}`
    if (style.transitionProperty !== 'none' && style.transitionDuration !== '0s') {
      const durations = style.transitionDuration.split(',')
      const curves = style.transitionTimingFunction.split(/,(?![^(]*\))/)
      style.transitionProperty.split(',').forEach((raw, i) => {
        const prop = raw.trim()
        const dur = (durations[i % durations.length] ?? '').trim()
        const ease = (curves[i % curves.length] ?? '').trim()
        out.push({ k: `${dur} ${ease}`, at })
        if (layout.test(prop)) out.push({ k: `layout-motion ${prop}`, at })
      })
    }
    if (style.animationName !== 'none')
      out.push({ k: `${style.animationDuration} ${style.animationTimingFunction}`, at })
  }
  return out
}
