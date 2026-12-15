/**
 * The foundations alone (`?foundation=<name>`): what every surface is drawn from, read from the
 * product's own sheets rather than listed by hand, so a token added there shows here by itself.
 * Colours: every `--lx-*` whose value is a colour, as a swatch with its name and value. Type: the
 * text sizes in the ui's face and the code's. Space: the spacing steps and the radii. Icons: the
 * ui's closed set of line glyphs. Pictures: the product's line pictures, still and in motion.
 */
import { Icon, ProductPicture } from '@localix-code/ui'
import { ICON_NAMES, PRODUCTS } from '@localix-code/ui/catalog'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import { Specimen, Specimens } from './specimen.tsx'

/** Every custom property the page's sheets declare that starts with `prefix`, in their order. */
function tokens(prefix: string): readonly string[] {
  const names = new Set<string>()
  const walk = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule)
        for (const name of rule.style) if (name.startsWith(prefix)) names.add(name)
      if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules)
    }
  }
  for (const sheet of document.styleSheets) walk(sheet.cssRules)
  return [...names]
}

const valueOf = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim()

const isColour = (value: string): boolean =>
  value !== '' && !/^-?[\d.]/.test(value) && CSS.supports('color', value)

/** A colour token as the page resolves it now (its `light-dark` and mixes worked out). */
function resolved(name: string): string {
  const probe = document.createElement('span')
  probe.style.color = `var(${name})`
  document.body.append(probe)
  const colour = getComputedStyle(probe).color
  probe.remove()
  return colour
}

function Colours() {
  const colours = tokens('--lx-').filter((name) => isColour(valueOf(name)))
  return (
    <div className="catalog-swatches">
      {colours.map((name) => (
        <figure key={name} className="catalog-swatch">
          <span className="catalog-swatch-chip" style={{ background: `var(${name})` }} />
          <figcaption>
            <code>{name}</code>
            <span>{resolved(name)}</span>
          </figcaption>
        </figure>
      ))}
    </div>
  )
}

function Type() {
  const sizes = tokens('--lx-text-')
  const faces = [
    ['--lx-font', 'The ui'],
    ['--lx-mono', 'Code'],
  ] as const
  return (
    <Specimens>
      {faces.map(([face, label]) => (
        <Specimen key={face} name={`${label} · ${face}`}>
          {sizes.map((size) => (
            <p
              key={size}
              className="catalog-type"
              style={{ fontFamily: `var(${face})`, fontSize: `var(${size})` }}
            >
              <code>{size}</code> Allow this browser on okak’s MacBook Pro
            </p>
          ))}
        </Specimen>
      ))}
    </Specimens>
  )
}

function Space() {
  return (
    <Specimens>
      <Specimen name="Spacing · --lx-space-*">
        {tokens('--lx-space-').map((name) => (
          <p key={name} className="catalog-measure">
            <code>{name}</code>
            <span className="catalog-bar" style={{ width: `var(${name})` }} />
            <span>{valueOf(name)}</span>
          </p>
        ))}
      </Specimen>
      <Specimen name="Radius · --lx-radius-*">
        <div className="catalog-row">
          {tokens('--lx-radius-').map((name) => (
            <figure key={name} className="catalog-radius">
              <span style={{ borderRadius: `var(${name})` }} />
              <figcaption>
                <code>{name}</code> {valueOf(name)}
              </figcaption>
            </figure>
          ))}
        </div>
      </Specimen>
    </Specimens>
  )
}

function Icons() {
  return (
    <div className="catalog-icons">
      {ICON_NAMES.map((name) => (
        <figure key={name} className="catalog-icon">
          <Icon name={name} size={16} />
          <figcaption>{name}</figcaption>
        </figure>
      ))}
    </div>
  )
}

function Pictures() {
  return (
    <Specimens>
      <Specimen name="In motion (a first screen, a story dialog)">
        <div className="catalog-row">
          {PRODUCTS.map((product) => (
            <ProductPicture key={product} product={product} size="hero" live />
          ))}
        </div>
      </Specimen>
      <Specimen name="Still (a card)">
        <div className="catalog-row">
          {PRODUCTS.map((product) => (
            <ProductPicture key={product} product={product} size="thumb" />
          ))}
        </div>
      </Specimen>
    </Specimens>
  )
}

/** Each foundation's page, by name. */
export const FOUNDATIONS: Readonly<
  Record<string, { readonly label: string; readonly draw: () => ReactNode }>
> = {
  colours: { label: 'Colours', draw: () => <Colours /> },
  type: { label: 'Type', draw: () => <Type /> },
  space: { label: 'Space and radius', draw: () => <Space /> },
  icons: { label: 'Icons', draw: () => <Icons /> },
  pictures: { label: 'Pictures', draw: () => <Pictures /> },
}

export function drawFoundation(root: HTMLElement, name: string): void {
  root.className = 'lx-ground catalog-page'
  const page = FOUNDATIONS[name]
  createRoot(root).render(page ? page.draw() : <p>No foundation {name}.</p>)
}
