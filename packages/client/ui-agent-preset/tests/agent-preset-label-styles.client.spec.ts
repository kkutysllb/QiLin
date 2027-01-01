/** Session-header preset label style contract: the read-only label paints no background. */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/AgentPresetLabel.module.css', import.meta.url)), 'utf8')
const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, ' ')

describe('AgentPresetLabel.module.css', () => {
  it('keeps the label transparent while preserving its inline geometry', () => {
    const label = /\.label\s*\{([^}]*)\}/.exec(withoutComments)?.[1] ?? ''
    expect(label).not.toMatch(/background(?:-color)?\s*:/)
    expect(label).toMatch(/gap:\s*4px/)
    expect(label).toMatch(/padding:\s*0 2px 0 0/)
    expect(label).toMatch(/border-radius:\s*6px/)
  })

  it('keeps the narrow title-row glyph box', () => {
    const narrow = /@container \(max-width: 540px\)\s*\{([\s\S]*?)\n\}/.exec(withoutComments)?.[1] ?? ''
    expect(narrow).toMatch(/width:\s*28px/)
    expect(narrow).toMatch(/height:\s*28px/)
  })
})
