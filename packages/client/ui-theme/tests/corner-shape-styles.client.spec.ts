/**
 * Corner-shape stylesheet contract, asserted against the CSS text on disk:
 * corner-shape.css smooths every rounded corner to the superellipse token
 * strictly inside a `@supports` guard, and every effectively full-round radius
 * in any package stylesheet pairs `corner-shape: round` in the same rule,
 * because a superellipse deforms a circle into a squircle (a spinner would
 * visibly wobble) and squares off capsule ends.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { atRuleBlock, packageStylesheets, parseRules } from './stylesheet-scan.ts'

/** The support guard prelude, spelled exactly as the sheet must spell it. */
const GUARD = '@supports (corner-shape: superellipse(1.5))'
/** The smoothing token corner-shape.css owns. */
const TOKEN = '--qilin-corner-shape'
/** The multiplier that turns written ordinary radii into superellipse radii. */
const SCALE = '--qilin-corner-radius-scale'

const baseCss = readFileSync(fileURLToPath(new URL('../src/styles/base.css', import.meta.url)), 'utf8')
const writtenRadii: [string, string][] = [
  ['--qilin-radius-xs', 'calc(3px * var(--qilin-corner-radius-scale))'],
  ['--qilin-radius-sm', 'calc(4px * var(--qilin-corner-radius-scale))'],
  ['--qilin-radius-md', 'calc(7px * var(--qilin-corner-radius-scale))'],
  ['--qilin-radius-lg', 'calc(10px * var(--qilin-corner-radius-scale))'],
  ['--qilin-radius-xl', 'calc(13px * var(--qilin-corner-radius-scale))'],
  ['--qilin-radius-panel', 'calc(14px * var(--qilin-corner-radius-scale))'],
]
/** Ordinary radius of each token, read from its `calc(Npx * scale)` definition. */
const tokenRadii = new Map(parseRules(baseCss).flatMap(rule => rule.declarations)
  .flatMap(([name, value]): [string, number][] => {
    const match = /^calc\(\s*(\d+(?:\.\d+)?)px\s*\*/.exec(value)
    return name.startsWith('--qilin-radius-') && match ? [[name, Number(match[1])]] : []
  }))

const sheetPath = fileURLToPath(new URL('../src/styles/corner-shape.css', import.meta.url))
const sheetCss = readFileSync(sheetPath, 'utf8')

/**
 * Whether a border-radius value makes the element full-round: an uncapped
 * fraction of the box (50%/100%) or a pill radius far above any box size.
 * Component-local radius indirections stay below the pill threshold, so the
 * check is lexical over literal components.
 * @param value - a border-radius declaration value.
 * @returns true when some component is full-round.
 */
function isFullRound(value: string): boolean {
  return value.split(/\s+/).some(part =>
    part === '50%' || part === '100%' || part === 'var(--qilin-radius-pill)'
    || (part.endsWith('px') && Number.parseFloat(part) >= 99))
}

describe('corner-shape.css smoothing', () => {
  const withoutComments = sheetCss.replace(/\/\*[\s\S]*?\*\//g, ' ')
  const guard = atRuleBlock(withoutComments, GUARD)

  it('declares the token and its application only inside the support guard', () => {
    // Outside the guard the declarations would be dropped as invalid anyway,
    // but only on engines without corner-shape; keeping everything inside the
    // guard states that unsupporting engines keep plain circular corners.
    expect(guard, GUARD).toBeDefined()
    const before = withoutComments.slice(0, withoutComments.indexOf(GUARD))
    const after = withoutComments.slice(guard!.end + 1)
    expect(before.trim(), `content before ${GUARD}`).toBe('')
    expect(after.trim(), `content after ${GUARD}`).toBe('')
  })

  it('defines the superellipse token on :root and applies it universally', () => {
    // corner-shape does not inherit, so only the universal selector (with the
    // generated ::before/::after) reaches every rounded surface.
    const rules = parseRules(withoutComments.slice(guard!.start + 1, guard!.end))
    const root = rules.find(rule => rule.selectors.includes(':root'))
    expect(root?.declarations).toContainEqual([TOKEN, 'superellipse(1.5)'])
    const universal = rules.find(rule => rule.selectors.includes('*'))
    expect(universal?.selectors).toEqual(['*', '*::before', '*::after'])
    expect(universal?.declarations).toContainEqual(['corner-shape', `var(${TOKEN})`])
  })

  it('keeps written radius tokens ordinary and raises their scale only inside the guard', () => {
    const base = parseRules(baseCss.replace(/\/\*[\s\S]*?\*\//g, ' '))
      .find(rule => rule.selectors.includes(':root'))
    expect(base?.declarations).toContainEqual([SCALE, '1'])
    for (const pair of writtenRadii) expect(base?.declarations).toContainEqual(pair)
    const root = parseRules(withoutComments.slice(guard!.start + 1, guard!.end))
      .find(rule => rule.selectors.includes(':root'))
    const scale = Number(root?.declarations.find(([name]) => name === SCALE)?.[1])
    expect(scale).toBeCloseTo(1 / 0.72, 3)
  })
})

/**
 * Full-round rules missing the `corner-shape: round` pairing.
 * @param css - stylesheet text.
 * @returns the offending selectors, in source order.
 */
function unpairedFullRound(css: string): string[] {
  return parseRules(css)
    .filter(rule => rule.declarations
      .some(([property, value]) => property === 'border-radius' && isFullRound(value)))
    .filter(rule => !rule.declarations
      .some(([property, value]) => property === 'corner-shape' && value === 'round'))
    .map(rule => rule.selectors.join(', '))
}

/** The corner scale engines with superellipse support apply. */
const supportedScale = Number(parseRules(sheetCss).flatMap(rule => rule.declarations)
  .find(([name]) => name === SCALE)?.[1])

/**
 * Read the radius a superellipse engine draws for a border-radius value.
 * Tokens and scaled literals multiply their ordinary radius by the supported
 * scale; a raw pixel radius is drawn as written.
 * @param radius - a border-radius declaration value.
 * @returns the drawn radius in px, or undefined for other values.
 */
function drawnRadius(radius: string): number | undefined {
  const token = /^var\((--qilin-radius-[a-z0-9]+)\)$/.exec(radius)
  if (token) {
    const ordinary = tokenRadii.get(token[1]!)
    return ordinary === undefined ? undefined : ordinary * supportedScale
  }
  const raw = /^(\d+(?:\.\d+)?)px$/.exec(radius)
  if (raw) return Number(raw[1])
  const calc = /^calc\(\s*(\d+(?:\.\d+)?)px\s*\*\s*var\(--qilin-corner-radius-scale(?:\s*,\s*1)?\)\s*\)$/.exec(radius)
  if (calc) return Number(calc[1]) * supportedScale
  return undefined
}

/**
 * Find finite radii that reach half the declared height under the superellipse
 * corner scale. Such a corner is clamped into a full-round end, which a
 * superellipse draws as a squared capsule; a capsule or circle writes `999px`
 * with `corner-shape: round` instead.
 * @param css - stylesheet text.
 * @returns offending declarations in source order.
 */
function superellipseCapsules(css: string): string[] {
  return parseRules(css).flatMap((rule) => {
    const declarations = new Map(rule.declarations)
    if (declarations.get('corner-shape') === 'round') return []
    const height = /^(\d+(?:\.\d+)?)px$/.exec(declarations.get('height') ?? declarations.get('block-size') ?? '')
    const radius = declarations.get('border-radius')
    if (!height || radius === undefined) return []
    const drawn = drawnRadius(radius)
    if (drawn === undefined || drawn < Number(height[1]) / 2) return []
    return [`${rule.selectors.join(', ')}: border-radius: ${radius}`]
  })
}

/**
 * Rules whose radius inherits from the parent without its corner shape.
 * @param css - stylesheet text.
 * @returns offending declarations in source order.
 */
function inheritedRadiiWithoutShape(css: string): string[] {
  return parseRules(css).flatMap((rule) => {
    const declarations = new Map(rule.declarations)
    if (declarations.get('corner-shape') === 'inherit') return []
    return rule.declarations
      .filter(([property, value]) => /^border(?:-[\w-]+)?-radius$/.test(property) && value === 'inherit')
      .map(([property]) => `${rule.selectors.join(', ')}: ${property}: inherit`)
  })
}

describe('full-round radii keep circular corners', () => {
  it('rejects a full-round radius without the pairing', () => {
    expect(unpairedFullRound('.a { border-radius: 50%; }')).toEqual(['.a'])
    expect(unpairedFullRound('.a { border-radius: 999px; }')).toEqual(['.a'])
    expect(unpairedFullRound('.a { border-radius: 50%; corner-shape: round; }')).toEqual([])
  })

  it('pairs corner-shape: round with every full-round border-radius under packages/', () => {
    // The universal superellipse reaches every element, so each circle and
    // pill states its own arc back; a new one without the pairing regresses
    // silently on supporting engines only, which no jsdom test renders.
    const unpaired = packageStylesheets().flatMap(file =>
      unpairedFullRound(readFileSync(file, 'utf8')).map(selectors => `${file} ${selectors}`))
    expect(unpaired).toEqual([])
  })

  it('rejects scaled radii that clamp into a superellipse capsule', () => {
    expect(supportedScale).toBeCloseTo(1 / 0.72, 3)
    expect(superellipseCapsules('.close { height: 28px; border-radius: calc(20px * var(--qilin-corner-radius-scale, 1)); }')).toHaveLength(1)
    expect(superellipseCapsules('.chip { height: 10px; border-radius: var(--qilin-radius-sm); }')).toHaveLength(1)
    expect(superellipseCapsules('.track { height: 2px; border-radius: 1px; }')).toHaveLength(1)
    expect(superellipseCapsules('.button { height: 32px; border-radius: var(--qilin-radius-md); }')).toEqual([])
    expect(superellipseCapsules('.dot { height: 2px; border-radius: 999px; corner-shape: round; }')).toEqual([])
    expect(superellipseCapsules('.card { min-height: 2px; border-radius: var(--qilin-radius-lg); }')).toEqual([])
  })

  it('draws every capsule in package stylesheets with circular ends', () => {
    const capsules = packageStylesheets().flatMap(file =>
      superellipseCapsules(readFileSync(file, 'utf8')).map(declaration => `${file} ${declaration}`))
    expect(capsules).toEqual([])
  })

  it('rejects an inherited radius that leaves the corner shape uninherited', () => {
    expect(inheritedRadiiWithoutShape('.fill { border-radius: inherit; }')).toHaveLength(1)
    expect(inheritedRadiiWithoutShape('.fill { border-radius: inherit; corner-shape: inherit; }')).toEqual([])
  })

  it('inherits the corner shape with every inherited radius in package stylesheets', () => {
    const mismatched = packageStylesheets().flatMap(file =>
      inheritedRadiiWithoutShape(readFileSync(file, 'utf8')).map(declaration => `${file} ${declaration}`))
    expect(mismatched).toEqual([])
  })
})
