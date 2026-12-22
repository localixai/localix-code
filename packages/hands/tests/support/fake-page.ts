/**
 * A page for the probe's checks, with no browser: a realm of its own (a page may change its
 * prototypes without touching the test's), the few DOM classes the probe keeps and calls, and the
 * probe installed first, as a host installs it: bundled here from its own source into one
 * plain script, the placeholders a host fills (`__TOKEN__`, `__CALL_KEY__`) left in.
 */

import { createContext, runInContext } from 'node:vm'

const bundle = await Bun.build({
  entrypoints: [new URL('../../src/probe/probe.ts', import.meta.url).pathname],
  format: 'iife',
})
const [first] = bundle.outputs
if (first === undefined) throw new Error('the probe bundled nothing')
const PROBE = await first.text()

const TOKEN = 'tok3n'
const KEY = 'k3y'

// The DOM, in the page's realm: a class per prototype the probe reads a method from.
const DOM = String.raw`
// Native DOM methods never call a page's builtins: the fake's keep their own.
const kept = (f) => (list, ...args) => Reflect.apply(f, list, args)
const push = kept(Array.prototype.push), cut = kept(Array.prototype.splice), place = kept(Array.prototype.indexOf)
class EventTarget {
  constructor() { Object.defineProperty(this, '_l', { value: new Map() }) }
  addEventListener(type, f) { push(this._l.get(type) || this._l.set(type, []).get(type), f) }
  removeEventListener() {}
}
class Node extends EventTarget {
  constructor() { super(); this.childNodes = []; this._parent = null; this.nodeType = 1; this._text = '' }
  appendChild(child) {
    if (!(child instanceof Node)) throw new TypeError('not a node')
    if (child._parent) cut(child._parent.childNodes, place(child._parent.childNodes, child), 1)
    child._parent = this
    push(this.childNodes, child)
    return child
  }
  get parentNode() { return this._parent }
  get parentElement() { return this.parentNode instanceof Element ? this.parentNode : null }
  contains(node) {
    if (!(node instanceof Node)) throw new TypeError('not a node')
    for (let n = node; n; n = n.parentNode) if (n === this) return true
    return false
  }
  get isConnected() { for (let n = this; n; n = n.parentNode) if (n === document) return true; return false }
  set textContent(text) { this._text = String(text) }
  get textContent() { return this._text + this.childNodes.map((c) => c.textContent).join('') }
}
class NodeList { get length() { return this._n } *[Symbol.iterator]() { for (let i = 0; i < this._n; i++) yield this[i] } }
const listOf = (items) => { const list = new NodeList(); items.forEach((e, i) => { list[i] = e }); list._n = items.length; return list }
class Element extends Node {
  constructor(name) { super(); this._name = name; this.tagName = name.toUpperCase(); this._attrs = new Map(); this._rect = { left: 0, top: 0, width: 0, height: 0 }; this.style = {} }
  get localName() { return this._name }
  setAttribute(name, value) { this._attrs.set(name, String(value)) }
  getAttribute(name) { return this._attrs.has(name) ? this._attrs.get(name) : null }
  hasAttribute(name) { return this._attrs.has(name) }
  get attributes() { return [...this._attrs].map(([name, value]) => ({ name, value })) }
  get id() { return this.getAttribute('id') || '' }
  get className() { return this.getAttribute('class') || '' }
  get children() { return this.childNodes.filter((c) => c instanceof Element) }
  get innerText() { return this.textContent }
  attachShadow(init) {
    const root = new ShadowRoot(this)
    if (init.mode === 'open') this.shadowRoot = root
    return root
  }
  remove() { if (this._parent) cut(this._parent.childNodes, place(this._parent.childNodes, this), 1); this._parent = null }
  matches() { return false }
  closest() { return null }
  querySelector() { return null }
  querySelectorAll() { return listOf([]) }
  getBoundingClientRect() { const r = this._rect; return { ...r, right: r.left + r.width, bottom: r.top + r.height } }
  getClientRects() { return this._hidden ? [] : [this.getBoundingClientRect()] }
}
class CharacterData extends Node {
  constructor(data) { super(); this._data = String(data) }
  get data() { return this._data }
  get nodeValue() { return this._data }
  get textContent() { return this._data }
}
class Text extends CharacterData { constructor(data) { super(data); this.nodeType = 3 } }
class HTMLElement extends Element {}
class DocumentFragment extends Node {}
class ShadowRoot extends DocumentFragment { constructor(host) { super(); this._host = host } get host() { return this._host } }
class Document extends Node {
  constructor() { super(); this.readyState = 'complete'; this.visibilityState = 'visible' }
  createElement(name) { return new HTMLElement(name) }
  createTextNode(data) { return new Text(data) }
  querySelectorAll() { return listOf([]) }
  querySelector() { return null }
}
class MutationObserver { observe() {} }
const posted = []
var document = new Document()
document.documentElement = document.appendChild(new HTMLElement('html'))
document.body = document.documentElement.appendChild(new HTMLElement('body'))
function addEventListener() {}
var webkit = { messageHandlers: { ipc: { postMessage(body) { posted.push(body) } } } }
var performance = { timeOrigin: 1, now: () => 0 }
var location = { href: 'https://shop.test/', hostname: 'shop.test', protocol: 'https:' }
var innerWidth = 1000, innerHeight = 800
var getComputedStyle = () => ({ getPropertyValue: () => '', visibility: 'visible', display: 'block' })
`

/** What the probe posts: a reply to a call. */
export interface Message {
  readonly id?: string
  readonly word?: string
  readonly ok?: unknown
  readonly err?: string
  readonly told?: unknown
}

/** A page with the probe installed; what it posted, and how the native side calls it. */
export function page() {
  const sandbox: Record<string, unknown> = { setTimeout, clearTimeout, console }
  for (const name of ['window', 'top', 'self']) sandbox[name] = sandbox
  const realm = createContext(sandbox)
  runInContext(DOM, realm)
  runInContext(PROBE.replace('__TOKEN__', TOKEN).replace('__CALL_KEY__', KEY), realm)
  const run = (source: string) => runInContext(source, realm)
  let calls = 0
  return {
    run,
    /** Every message the probe posted, parsed, with whether it was sealed with the run's token. */
    posted: (): { sealed: boolean; message: Message }[] =>
      run('posted').map((body: string) => {
        const [seal, ...json] = body.split('\n')
        const message: Message = JSON.parse(json.join('\n'))
        return { sealed: seal === TOKEN, message }
      }),
    /** The host's call, as it writes it: its key, a random id and its word. */
    call(name: string, args: unknown) {
      const id = `${++calls}${'7'.repeat(17)}`
      const word = `w${calls}`
      run(
        `window.__dloop_call(${JSON.stringify(KEY)}, ${JSON.stringify(id)}, ${JSON.stringify(word)}, ${JSON.stringify(name)}, ${JSON.stringify(args)})`,
      )
      return { id, word }
    },
  }
}

/** Let the page's promises and timers run. */
export const settled = () => new Promise((resolve) => setTimeout(resolve, 20))
