/**
 * Figma for the tests of the plugin's half that stands at the file: the fonts a person has, a text
 * whose letters each have a font of their own, frames, instances with their slots, and what became of
 * the undo. That half is typed by Figma's own typings, which no page may see, so it is loaded here
 * by its path and called by the shapes below.
 */
interface FontName {
  readonly family: string
  readonly style: string
}

const FACES: Readonly<Record<string, readonly string[]>> = {
  Inter: ['Regular', 'Italic', 'Semi Bold', 'Bold', 'Bold Italic'],
  Georgia: ['Regular', 'Italic', 'Bold', 'Bold Italic'],
  Oswald: ['Regular', 'Bold'],
}

const MIXED = Symbol('mixed')

/** The plugin's modules, untyped here. */
const plugin = (file: string): Promise<Readonly<Record<string, unknown>>> =>
  import(`../../src/plugin/${file}.ts`)

export class FakeNode {
  readonly id: string = crypto.randomUUID()
  name = 'Layer'
  parent: FakeNode | null = null
  removed = false
  readonly children: FakeNode[] = []
  fills: unknown = null
  readonly visible = true

  constructor(readonly type: string) {}

  appendChild(node: FakeNode): void {
    if (this.ofInstance()) throw new Error('Cannot move node. New parent is an instance')
    this.insertChild(this.children.length, node)
  }

  /** Figma's own rule: what an instance holds is its component's to say, but for its slots. */
  protected ofInstance(): boolean {
    return this.parent?.ofInstance() ?? false
  }

  insertChild(at: number, node: FakeNode): void {
    node.leave()
    this.children.splice(at, 0, node)
    node.parent = this
  }

  remove(): void {
    this.leave()
    this.removed = true
  }

  private leave(): void {
    const { parent } = this
    if (parent !== null) parent.children.splice(parent.children.indexOf(this), 1)
    this.parent = null
  }
}

/** A component's instance: of all layers it alone has a main component. */
export class FakeInstance extends FakeNode {
  constructor() {
    super('INSTANCE')
  }

  getMainComponentAsync(): Promise<null> {
    return Promise.resolve(null)
  }

  protected override ofInstance(): boolean {
    return true
  }
}

/** A component's slot: the place in its instances that takes layers, and alone can be reset. */
export class FakeSlot extends FakeNode {
  constructor() {
    super('SLOT')
  }

  resetSlot(): void {
    this.children.length = 0
  }

  protected override ofInstance(): boolean {
    return false
  }
}

/** A text by its runs: each its words, in a font of its own. */
export class FakeText extends FakeNode {
  private fonts: FontName[]
  private words: string
  fontSize = 12
  lineHeight: unknown = null
  textAlignHorizontal = 'LEFT'

  constructor(...runs: readonly (readonly [words: string, family: string, style: string])[]) {
    super('TEXT')
    this.words = runs.map(([words]) => words).join('')
    this.fonts = runs.flatMap(([words, family, style]) =>
      Array.from(words, () => ({ family, style })),
    )
  }

  get characters(): string {
    return this.words
  }

  set characters(words: string) {
    const [first = this.fontName as FontName] = this.fonts
    this.words = words
    this.fonts = Array.from(words, () => first)
  }

  private empty: FontName = { family: 'Inter', style: 'Regular' }

  get fontName(): FontName | symbol {
    const runs = this.getStyledTextSegments()
    return runs.length > 1 ? MIXED : (runs[0]?.fontName ?? this.empty)
  }

  set fontName(font: FontName | symbol) {
    this.empty = font as FontName
    this.setRangeFontName(0, this.words.length, font as FontName)
  }

  setRangeFontName(start: number, end: number, font: FontName): void {
    this.fonts = this.fonts.map((had, at) => (at >= start && at < end ? font : had))
  }

  getRangeAllFontNames(): readonly FontName[] {
    return this.getStyledTextSegments().map(({ fontName }) => fontName)
  }

  getStyledTextSegments() {
    const runs: { start: number; end: number; fontName: FontName }[] = []
    for (const [at, font] of this.fonts.entries()) {
      const last = runs.at(-1)
      if (last?.fontName.family === font.family && last.fontName.style === font.style)
        last.end = at + 1
      else runs.push({ start: at, end: at + 1, fontName: font })
    }
    return runs
  }

  /** Its runs as `words: family style`. */
  said(): readonly string[] {
    return this.getStyledTextSegments().map(
      ({ start, end, fontName: { family, style } }) =>
        `${this.words.slice(start, end)}: ${family} ${style}`,
    )
  }
}

/** Puts a Figma with an empty page where the plugin looks for it. */
export function fakeFigma() {
  const page = new FakeNode('PAGE')
  const made = <T extends FakeNode>(node: T): T => {
    page.insertChild(page.children.length, node)
    return node
  }
  const figma = {
    currentPage: page,
    loadFontAsync: async () => undefined,
    listAvailableFontsAsync: async () =>
      Object.entries(FACES).flatMap(([family, styles]) =>
        styles.map((style) => ({ fontName: { family, style } })),
      ),
    createFrame: () => made(new FakeNode('FRAME')),
    createText: () => made(new FakeText()),
    commitUndo: () => undefined,
  }
  Object.assign(globalThis, { figma })
  return { page, made }
}

/** Sets `look` on a layer as `change_design` and `draw_design` do; what the agent is told of it. */
export async function look(node: FakeNode, asked: object): Promise<string | null> {
  const { setLook } = await plugin('look')
  const { Fonts } = await plugin('fonts')
  const set = setLook as (node: FakeNode, look: object, fonts: unknown) => Promise<string | null>
  return set(node, asked, new (Fonts as new () => unknown)())
}

/** Draws `layers` into `into`, or on the page, as `draw_design` does. */
export async function draw(layers: readonly object[], into: FakeNode | null): Promise<void> {
  const loaded = await plugin('draw')
  const drawing = loaded['draw'] as (
    layers: readonly object[],
    into: FakeNode | null,
    find: () => Promise<never>,
  ) => Promise<unknown>
  await drawing(layers, into, () => Promise.reject(new Error('nothing is copied here')))
}

/** The layer as one that may be drawn into; throws, saying why, where it may not. */
export async function holding(node: FakeNode): Promise<unknown> {
  const { holding: held } = await plugin('draw')
  return (held as (node: FakeNode) => unknown)(node)
}
