/** The back-to-bottom control sits on the composer axis, centered rather than pinned to the trailing edge. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/chat/ChatView.module.css', import.meta.url)), 'utf8')

function rule(selector: string): string {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, ' ')
  for (const match of stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if ((match[1] ?? '').split(',').map(part => part.trim()).includes(selector)) return match[2] ?? ''
  }
  throw new Error(`missing ${selector} rule`)
}

describe('back-to-bottom placement', () => {
  it('centers the floating control on the composer axis instead of aligning it right', () => {
    const slot = rule('.toBottomSlot')
    expect(slot).toMatch(/display:\s*flex/)
    expect(slot).toMatch(/justify-content:\s*center/)
    expect(slot).not.toMatch(/padding-right/)
  })
})
