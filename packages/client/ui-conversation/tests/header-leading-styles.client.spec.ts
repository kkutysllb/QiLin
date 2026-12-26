/** Title-row alignment contract for the macOS header leading controls. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(
  fileURLToPath(new URL('../src/client/skeleton/ConversationRoot.module.css', import.meta.url)), 'utf8',
).replace(/\/\*[\s\S]*?\*\//gu, ' ')

/** Declarations of the first rule whose selector list includes the exact selector. */
function declarations(selector: string): Map<string, string> | undefined {
  for (const [, selectorList = '', body = ''] of css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
    if (!selectorList.split(',').map(value => value.trim()).includes(selector)) continue
    const found = new Map<string, string>()
    for (const part of body.split(';')) {
      const colon = part.indexOf(':')
      if (colon === -1) continue
      found.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim().replace(/\s+/gu, ' '))
    }
    return found
  }
  return undefined
}

describe('ConversationRoot.module.css macOS leading controls', () => {
  it('centers the 28px leading controls on the 30px title row', () => {
    const leading = declarations(":global(html[data-platform='darwin']) :global([data-sidebar-collapsed]) .headerLeading")
    expect(leading?.get('grid-row')).toBe('1')
    expect(leading?.get('grid-column')).toBe('1')
    expect(leading?.get('align-self')).toBe('center')
    // The title row is the first fixed 30px track under the 10px header inset;
    // a 28px box centered on it starts at y 11 and centers at y 25 with the title.
    const header = declarations(":global(html[data-platform='darwin']) :global([data-sidebar-collapsed]) .header:has(.tabs)")
    expect(header?.get('grid-template-rows')).toBe('30px auto')
  })
})
