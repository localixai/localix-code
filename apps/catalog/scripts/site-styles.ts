/**
 * The styles one moment of the site's frames uses, out of all the page has. They are read from the
 * sheets' own text: what a browser gives back of a rule loses a shorthand that holds a variable.
 */
import type { Page } from '@playwright/test'
import { parse } from 'postcss'
import type { AtRule, ChildNode, Container, Rule } from 'postcss'

/** Parts of a selector that no element shows while the page stands still. */
const PASSING =
  /::?(?:before|after|placeholder|marker|selection|backdrop|-webkit-[\w-]+|-moz-[\w-]+|hover|active|focus(?:-visible|-within)?)(?![\w-])(?:\([^)]*\))?/g

const bare = (selector: string): string => selector.replaceAll(PASSING, '').trim() || '*'

const isAt = (node: ChildNode): node is AtRule => node.type === 'atrule'
const inFrames = (rule: Rule): boolean =>
  rule.parent?.type === 'atrule' && (rule.parent as AtRule).name.endsWith('keyframes')
const nested = (rule: Rule): boolean => rule.parent?.type === 'rule'

/** Takes out every at-rule left with nothing in it. */
function sweep(container: Container): void {
  container.each((node) => {
    if (!isAt(node) || node.nodes === undefined) return
    sweep(node)
    if (node.nodes.length === 0) node.remove()
  })
}

export async function stylesOf(page: Page): Promise<readonly string[]> {
  const sheets = await page.evaluate(() =>
    [...document.querySelectorAll('style')].map((sheet) => sheet.textContent ?? ''),
  )
  const root = parse(sheets.join('\n'))
  const rules: Rule[] = []
  root.walkRules((rule) => {
    if (!inFrames(rule) && !nested(rule)) rules.push(rule)
  })
  const asked = rules.map((rule) => rule.selectors.map(bare))
  const used = await page.evaluate(
    (all) =>
      all.map((selectors) =>
        selectors.some((selector) => {
          try {
            return document.querySelector(selector) !== null
          } catch {
            return false
          }
        }),
      ),
    asked,
  )
  rules.forEach((rule, index) => {
    if (!used[index]) rule.remove()
  })
  root.walkComments((comment) => void comment.remove())
  // The icons' font is put in anew with the glyphs in sight alone; the others are for code and maths.
  root.walkAtRules(/^(?:font-face|import|charset)$/, (rule) => void rule.remove())
  const moves: AtRule[] = []
  root.walkAtRules(/keyframes$/, (rule) => {
    moves.push(rule.clone())
    rule.remove()
  })
  sweep(root)
  const styles = root.toString()
  const html = await page.evaluate(() => document.getElementById('root')?.innerHTML ?? '')
  const played = moves.filter((move) =>
    new RegExp(`(?<![\\w-])${move.params}(?![\\w-])`).test(styles + html),
  )
  return [...root.nodes, ...played].map((node) => node.toString().replaceAll(/\s*\n\s*/g, ' '))
}
