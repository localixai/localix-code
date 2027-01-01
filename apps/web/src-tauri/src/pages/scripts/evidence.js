/**
 * An element's evidence (TERM-136, `ElementEvidence` of `packages/contracts/src/context.ts`), taken
 * in Localix's own content world as the person picks it (`pick.js` is handed this function): its
 * role and accessible name as the hands' outline says a control's, a CSS selector that finds it
 * now (its id, else a short path of tags and places, checked to find it and none else), its
 * visible text, its markup written from the live tree with secrets left out (every `value` and
 * every attribute named like a secret, event handlers, the text of a field, a script or a style,
 * and the query and fragment of each address in `href`, `src`, `action` and the like), its box in
 * the viewport and the viewport's size, all in CSS pixels. The markup is written here, never
 * cloned, so no element of the page is made (a custom element's constructor would be the page's
 * code). Each part is cut to the contract's limits; the shell cuts them again. It is an argument of
 * the pick's call, an expression, so it opens with no `;` (one there would not parse).
 */
;(function (el) {
  const LIMITS = { text: 300, html: 1000, name: 200, selector: 500 }
  const cut = (text, most) => {
    const one = String(text ?? '')
      .replace(/\s+/g, ' ')
      .trim()
    return one.length > most ? `${one.slice(0, most - 1)}…` : one
  }
  const ROLES = {
    A: 'link',
    BUTTON: 'button',
    SELECT: 'combobox',
    TEXTAREA: 'textbox',
    IMG: 'img',
    H1: 'heading',
    H2: 'heading',
    H3: 'heading',
    H4: 'heading',
    H5: 'heading',
    H6: 'heading',
    NAV: 'navigation',
    MAIN: 'main',
    FORM: 'form',
    TABLE: 'table',
    LI: 'listitem',
    UL: 'list',
    OL: 'list',
    P: 'paragraph',
    DIALOG: 'dialog',
    LABEL: 'label',
  }
  const INPUTS = {
    checkbox: 'checkbox',
    radio: 'radio',
    button: 'button',
    submit: 'button',
    reset: 'button',
    range: 'slider',
    search: 'searchbox',
    number: 'spinbutton',
  }
  const roleOf = (e) => {
    const said = e.getAttribute('role')?.trim().split(/\s+/)[0]
    if (said) return said
    if (e.tagName === 'INPUT') return INPUTS[e.type] ?? 'textbox'
    if (e.tagName === 'A' && !e.hasAttribute('href')) return 'generic'
    return ROLES[e.tagName] ?? 'generic'
  }
  const nameOf = (e) => {
    const label = e.getAttribute('aria-label')
    if (label?.trim()) return cut(label, LIMITS.name)
    const by = e.getAttribute('aria-labelledby')
    if (by) {
      const text = by
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
      if (text.trim()) return cut(text, LIMITS.name)
    }
    if (e.labels?.length)
      return cut([...e.labels].map((one) => one.textContent ?? '').join(' '), LIMITS.name)
    for (const attribute of ['alt', 'title', 'placeholder']) {
      const value = e.getAttribute(attribute)
      if (value?.trim()) return cut(value, LIMITS.name)
    }
    return cut(e.innerText ?? e.textContent ?? '', LIMITS.name)
  }
  // An id a page made up at random (long runs of digits) changes on the next load: not stable.
  const stable = (id) => id !== '' && !/\d{4,}/.test(id)
  const selectorOf = (e) => {
    const steps = []
    for (let n = e; n && n.nodeType === 1 && steps.length < 24; n = n.parentElement) {
      if (stable(n.id)) {
        steps.unshift(`#${CSS.escape(n.id)}`)
        break
      }
      if (n === document.documentElement) {
        steps.unshift('html')
        break
      }
      const same = n.parentElement
        ? [...n.parentElement.children].filter((c) => c.tagName === n.tagName)
        : []
      const tag = n.localName
      steps.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(n) + 1})` : tag)
    }
    const selector = steps.join(' > ')
    if (selector.length > LIMITS.selector) return null
    try {
      const found = document.querySelectorAll(selector)
      return found.length === 1 && found[0] === e ? selector : null
    } catch {
      return null
    }
  }
  const SECRET = /token|secret|passw|auth|session|csrf|key|signature|credential|nonce|otp/i
  const ADDRESSES = [
    'href',
    'src',
    'action',
    'formaction',
    'poster',
    'cite',
    'data',
    'background',
    'ping',
    'xlink:href',
  ]
  const bare = (url) => url.trim().split(/[?#]/)[0]
  const SILENT = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT', 'TEMPLATE'])
  const VOID = new Set([
    'area',
    'base',
    'br',
    'col',
    'embed',
    'hr',
    'img',
    'input',
    'link',
    'meta',
    'source',
    'track',
    'wbr',
  ])
  const text = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const quoted = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  const attributeOf = (attribute) => {
    const name = attribute.name.toLowerCase()
    if (name === 'value' || name.startsWith('on') || SECRET.test(name)) return ''
    let value = attribute.value
    if (ADDRESSES.includes(name)) value = bare(value)
    else if (name === 'srcset')
      value = value
        .split(',')
        .map((one) =>
          one
            .trim()
            .split(/\s+/)
            .map((part, at) => (at === 0 ? bare(part) : part))
            .join(' '),
        )
        .join(', ')
    else if (SECRET.test(value) && /[=:]/.test(value)) return ''
    return ` ${attribute.name}="${quoted(value)}"`
  }
  const write = (node, out) => {
    if (out.length > LIMITS.html) return out
    if (node.nodeType === 3) {
      return SILENT.has(node.parentElement?.tagName)
        ? out
        : out + text(node.data.replace(/\s+/g, ' '))
    }
    if (node.nodeType !== 1) return out
    const name = node.localName
    let written = `${out}<${name}${[...node.attributes].map(attributeOf).join('')}>`
    if (VOID.has(name)) return written
    for (const child of node.childNodes) written = write(child, written)
    return `${written}</${name}>`
  }
  const html = write(el, '')
  const box = el.getBoundingClientRect()
  return {
    role: cut(roleOf(el), LIMITS.name),
    name: nameOf(el),
    selector: selectorOf(el),
    text: cut(el.innerText ?? el.textContent ?? '', LIMITS.text),
    html: html.length > LIMITS.html ? `${html.slice(0, LIMITS.html - 1)}…` : html,
    box: {
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: Math.round(box.width),
      height: Math.round(box.height),
    },
    viewport: { width: innerWidth, height: innerHeight },
  }
})
