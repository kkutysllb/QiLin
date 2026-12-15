/** The right sidebar's first dock column draws the divider against the conversation. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/components/dockkit.module.css', import.meta.url)), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')

describe('dockkit side divider', () => {
  it('draws a visible 1px left border on the first docked column host', () => {
    expect(css).toMatch(new RegExp([
      String.raw`\.tabCell\[data-dockkit-host='dock'\]\[data-dockkit-column='0'\]`,
      String.raw`\s*>\s*\.tabHost\s*\{[^}]*border-left:\s*1px solid var\(--qilin-alias-border-l4\);`,
    ].join('')))
  })
})
