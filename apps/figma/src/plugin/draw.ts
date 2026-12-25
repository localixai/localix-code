/**
 * Layers drawn and changed for the agent, each call one step of Figma's undo: what was asked is read
 * whole first (`design/spec.ts`), and a drawing that fails on the way is taken out again, so the
 * file never keeps half of one. What was drawn is shown to the person and said back to the agent as
 * an outline, with the ids it goes on by.
 */
import type { Change, Drawn, Look } from '../design/spec.ts'
import { Fonts } from './fonts.ts'
import { setLook, setStand } from './look.ts'

type Parent = PageNode | (SceneNode & ChildrenMixin)

/** How far a new drawing stands from what is already on the page. */
const APART = 80

const LAID: ReadonlySet<Look['layout']> = new Set(['row', 'column'])

/** A frame that lays its layers out is as large as they are, on each side it was given no size for. */
const sized = ({ look }: Drawn): Look =>
  LAID.has(look.layout) ? { width: 'hug', height: 'hug', ...look } : look

/** Without the grey or white Figma gives a new shape: one that asked for no fill has none. */
function bare<T extends MinimalFillsMixin>(node: T): T {
  node.fills = []
  return node
}

/** A drawing under way: its fonts, and what the agent is told besides the outline. */
class Drawing {
  readonly fonts = new Fonts()
  readonly notes = new Set<string>()

  constructor(private readonly find: (id: string) => Promise<SceneNode>) {}

  async look(node: SceneNode, look: Look): Promise<void> {
    const note = await setLook(node, look, this.fonts)
    if (note !== null) this.notes.add(note)
  }

  /** The layer with all that is in it, in `parent`. */
  async layer(drawn: Drawn, parent: Parent): Promise<SceneNode> {
    const node = await this.make(drawn)
    const look = sized(drawn)
    try {
      // It is on the page as it is made: a parent that takes it not leaves it there.
      parent.appendChild(node)
      await this.look(node, look)
      // Its own size first: a child that fills it needs one to fill. What it hugs is known after.
      setStand(node, look)
      for (const child of drawn.children)
        // One after another: their order in the parent is the order asked for.
        // oxlint-disable-next-line no-await-in-loop
        await this.layer(child, node as FrameNode)
      setStand(node, look)
      return node
    } catch (error) {
      if (!node.removed) node.remove()
      throw error
    }
  }

  private async make(drawn: Drawn): Promise<SceneNode> {
    const makes: { readonly [K in Drawn['kind']]: () => SceneNode | Promise<SceneNode> } = {
      frame: () => bare(figma.createFrame()),
      text: () => figma.createText(),
      rectangle: () => bare(figma.createRectangle()),
      ellipse: () => bare(figma.createEllipse()),
      svg: () => {
        try {
          return figma.createNodeFromSvg(drawn.svg ?? '')
        } catch {
          throw new Error(
            `the \`svg\` of ${JSON.stringify(drawn.look.name ?? 'a layer')} is no SVG Figma reads`,
          )
        }
      },
      copy: async () => {
        const of = await this.find(drawn.of ?? '')
        return of.clone()
      },
    }
    return makes[drawn.kind]()
  }
}

/** Free room to the right of everything on the page, level with its top. */
function room(
  page: PageNode,
  besides: ReadonlySet<SceneNode>,
): { readonly x: number; readonly y: number } {
  const there = page.children.filter((node) => !besides.has(node))
  if (there.length === 0) return { x: 0, y: 0 }
  return {
    x: Math.round(Math.max(...there.map(({ x, width }) => x + width)) + APART),
    y: Math.round(Math.min(...there.map(({ y }) => y))),
  }
}

export interface Done {
  readonly layers: readonly SceneNode[]
  /** The names of those taken out. */
  readonly removed: readonly string[]
  readonly notes: readonly string[]
}

/** Draws `layers` into `into`, or on the page beside what is there. */
export async function draw(
  layers: readonly Drawn[],
  into: Parent | null,
  find: (id: string) => Promise<SceneNode>,
): Promise<Done> {
  const drawing = new Drawing(find)
  const parent = into ?? figma.currentPage
  const made: SceneNode[] = []
  try {
    for (const drawn of layers) {
      // oxlint-disable-next-line no-await-in-loop
      const node = await drawing.layer(drawn, parent)
      made.push(node)
      const { x, y } = drawn.look
      if (into === null && x === undefined && y === undefined)
        Object.assign(node, room(figma.currentPage, new Set([node])))
    }
  } catch (error) {
    for (const node of made) if (!node.removed) node.remove()
    throw error
  }
  figma.commitUndo()
  return { layers: made, removed: [], notes: [...drawing.notes] }
}

/** Whether what the layer holds is an instance's: it is one, which alone has a main component, or is
 *  inside one with no slot, which alone can be reset, nearer above it. */
const inInstance = (node: BaseNode | null): boolean =>
  node !== null &&
  !('resetSlot' in node) &&
  ('getMainComponentAsync' in node || inInstance(node.parent))

/** The layer as one others may be put in. What an instance holds is its component's to say: Figma
 *  puts layers in its slots alone. */
export function holding(node: SceneNode): SceneNode & ChildrenMixin {
  if (inInstance(node))
    throw new Error(
      `${JSON.stringify(node.name)} is of a component's instance, and an instance takes no layers but in its slots: draw into a slot of it, into its main component, or beside the instance`,
    )
  if ('insertChild' in node) return node
  throw new Error(`${JSON.stringify(node.name)} holds no layers`)
}

/** Puts a layer into another, or in another place among those it is with; whether it was asked to. */
function move(node: SceneNode, into: ChildrenMixin | null, index: number | null): boolean {
  if (into === null && index === null) return false
  const parent = into ?? node.parent
  if (parent === null) return false
  const last = parent.children.filter((child) => child !== node).length
  parent.insertChild(Math.min(index ?? last, last), node)
  return true
}

/** Where a moved layer now stands, for the agent. */
function standing(node: SceneNode): string {
  const { parent } = node
  const at = parent === null ? 0 : parent.children.indexOf(node)
  return `Moved ${JSON.stringify(node.name)} into ${JSON.stringify(parent?.name ?? '')}, place ${at}.`
}

/** Makes `changes` in order; one that fails says how many were made before it. */
export async function change(
  changes: readonly Change[],
  find: (id: string) => Promise<SceneNode>,
): Promise<Done> {
  const drawing = new Drawing(find)
  // Every layer is found before any is touched: a wrong id changes nothing.
  const nodes = await Promise.all(changes.map(({ id }) => find(id)))
  const into = await Promise.all(
    changes.map(async ({ into: id }) => (id === null ? null : holding(await find(id)))),
  )
  const removed: string[] = []
  let done = 0
  try {
    for (const [at, { remove, look, index }] of changes.entries()) {
      const node = nodes[at]
      if (node === undefined || node.removed) continue
      if (remove) {
        removed.push(node.name)
        node.remove()
      } else {
        if (move(node, into[at] ?? null, index)) drawing.notes.add(standing(node))
        // oxlint-disable-next-line no-await-in-loop
        await drawing.look(node, look)
        setStand(node, look)
      }
      done += 1
    }
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error)
    const before = done === 0 ? 'Nothing was changed.' : `The ${done} before it were made.`
    throw new Error(`changes[${done}]: ${said}. ${before}`, { cause: error })
  } finally {
    figma.commitUndo()
  }
  return { layers: nodes.filter((node) => !node.removed), removed, notes: [...drawing.notes] }
}
