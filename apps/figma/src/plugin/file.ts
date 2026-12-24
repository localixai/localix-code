/**
 * The open file as the page asks for it (`Asks`): layers found by id (the selection, else the
 * page's own when none is named), written in words, drawn as a picture or as SVG, and what the agent
 * draws and changes (`draw.ts`), said back as the layers now are.
 */
import type { AnswerOf, AskKind, AskOf, Selection } from '../bridge.ts'
import type { Layer, Names } from '../design/layer.ts'
import type { Limits } from '../design/outline.ts'
import { outline } from '../design/outline.ts'
import type { Done } from './draw.ts'
import { change, draw, holding } from './draw.ts'

/** The plain shape an outline reads, of Figma's own layer. */
const layerOf = (node: SceneNode): Layer => node as unknown as Layer

const NAMES: Names = {
  style: async (id) => (await figma.getStyleByIdAsync(id))?.name ?? null,
  variable: async (id) => (await figma.variables.getVariableByIdAsync(id))?.name ?? null,
  component: async (layer) => {
    const node = await figma.getNodeByIdAsync(layer.id)
    const main =
      node !== null && 'getMainComponentAsync' in node ? await node.getMainComponentAsync() : null
    if (!main) return null
    // A variant is called by its set: its own name is only which one of them it is.
    return main.parent !== null && 'defaultVariant' in main.parent ? main.parent.name : main.name
  },
}

/** How a chip calls the selection: the one layer's name, or how many there are. */
export function selection(): Selection | null {
  const { selection: nodes } = figma.currentPage
  const [first] = nodes
  if (first === undefined) return null
  const label = nodes.length === 1 ? first.name : `${nodes.length} layers`
  return { ids: nodes.map(({ id }) => id), label }
}

const isLayer = (node: BaseNode | null): node is SceneNode => node !== null && 'visible' in node

async function found(ids: readonly string[]): Promise<readonly SceneNode[]> {
  const nodes = await Promise.all(ids.map((id) => figma.getNodeByIdAsync(id)))
  const gone = ids.filter((_, at) => !isLayer(nodes[at] ?? null))
  if (gone.length > 0) throw new Error(`no layer ${gone.join(', ')} in this file`)
  return nodes.filter(isLayer)
}

/** The layer to draw: the one named, else the one selected. */
async function one(id: string | null): Promise<SceneNode> {
  const { selection: nodes } = figma.currentPage
  const [layer] = id === null ? nodes : await found([id])
  if (layer === undefined) throw new Error('nothing is selected: name a layer by its id')
  if (id === null && nodes.length > 1)
    throw new Error('several layers are selected: name one of them by its id')
  return layer
}

const layerAt = async (id: string): Promise<SceneNode> => {
  const [layer] = await found([id])
  if (layer === undefined) throw new Error(`no layer ${id} in this file`)
  return layer
}

/** How much of what was done is said back: the ids to go on by, not every square of a grid. */
const BRIEF: Limits = { layers: 60, text: 120 }

/** Says back what was done, as the layers now are. */
async function told({ layers, removed, notes }: Done, what: string): Promise<string> {
  const gone = removed.length === 0 ? '' : `Removed: ${removed.join(', ')}.`
  const said = layers.length === 0 ? '' : await outline(layers.map(layerOf), NAMES, BRIEF)
  return [gone, ...notes, said === '' ? '' : `${what}\n\n${said}`]
    .filter((line) => line !== '')
    .join('\n\n')
}

type Reads = { readonly [K in AskKind]: (ask: AskOf<K>) => Promise<AnswerOf<K>> }

export const READS: Reads = {
  outline: async ({ of }) => {
    const { name, children, selection: chosen } = figma.currentPage
    const all = of === 'page' || chosen.length === 0 ? children : chosen
    const layers = typeof of === 'string' ? all : await found(of)
    const said = await outline(layers.map(layerOf), NAMES)
    const file = `file: ${figma.root.name}, page: ${name}`
    return said === '' ? `${file}\nThe page is empty.` : `${file}\n\n${said}`
  },
  picture: async ({ id, most }) => {
    const layer = await one(id)
    const longest = Math.max(layer.width, layer.height, 1)
    // Twice its size for a crisp look, never past what a model reads anyway.
    const value = Math.min(2, most / longest)
    const png = await layer.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value } })
    return { name: layer.name, png }
  },
  draw: async ({ layers, into }) => {
    const holder = into === null ? null : holding(await layerAt(into))
    const done = await draw(layers, holder, layerAt)
    // As Figma does with what is pasted: in sight and selected, so what is asked next is of it. A
    // change to what the person already looks at moves nothing.
    if (into === null) figma.currentPage.selection = done.layers
    figma.viewport.scrollAndZoomIntoView(done.layers)
    return told(done, `Drawn${into === null ? ' and selected' : ''}. The layers, with their ids:`)
  },
  change: async ({ changes }) => told(await change(changes, layerAt), 'Changed. As they are now:'),
  svg: async ({ id }) =>
    (await one(id)).exportAsync({ format: 'SVG_STRING', svgOutlineText: false }),
}

/** Selects the layers that are still in the file and brings them into sight. */
export async function show(ids: readonly string[]): Promise<void> {
  const nodes = (await Promise.all(ids.map((id) => figma.getNodeByIdAsync(id)))).filter(isLayer)
  const [first] = nodes
  if (first === undefined) return void figma.notify('Those layers are no longer in this file.')
  const page = pageOf(first)
  if (page === null) return
  await figma.setCurrentPageAsync(page)
  const here = nodes.filter((node) => pageOf(node) === page)
  figma.currentPage.selection = here
  figma.viewport.scrollAndZoomIntoView(here)
}

/** The page a layer is on. */
function pageOf(layer: SceneNode): PageNode | null {
  let at: BaseNode | null = layer
  while (at !== null && !('selection' in at)) at = at.parent
  return at
}
