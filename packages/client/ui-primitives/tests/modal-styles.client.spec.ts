/**
 * The modal's caption clearance as CSS text: the root still blocks clicks over
 * the whole viewport, while only the painted mask stops below the Windows
 * caption and a tall card keeps clear of the frame's published overlay inset.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/Modal.module.css', import.meta.url)), 'utf8')

/**
 * The declarations of one top-level rule.
 * @param selector - the rule's selector text, as written in the stylesheet.
 * @returns the rule body.
 */
function declarations(selector: string): string {
  const rule = new RegExp(`\\${selector} \\{([^}]*)\\}`).exec(css)
  if (rule === null) throw new Error(`Modal.module.css has no ${selector} rule`)
  return rule[1] ?? ''
}

describe('Modal.module.css', () => {
  it('blocks clicks over the whole viewport, caption included', () => {
    const root = declarations('.root')
    expect(root).toContain('position: fixed')
    expect(root).toContain('inset: 0')
  })

  it('paints below the desktop frame caption and keeps the caption unpainted', () => {
    expect(declarations('.mask')).toContain('inset: var(--dsh-frame-chrome-top, 0px) 0 0')
  })

  it('keeps a tall card clear of the frame top inset', () => {
    expect(declarations('.root')).toContain('padding: max(24px, var(--dsh-frame-overlay-top, 24px)) 24px')
  })
})
