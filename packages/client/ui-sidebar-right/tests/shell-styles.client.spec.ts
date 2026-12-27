/** Static checks for the panel shell's slide-distance scoping. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/shell/SidebarRight.module.css', import.meta.url)), 'utf8')

describe('SidebarRight.module.css shell', () => {
  it('stops the slide distance before the pane and tab contents', () => {
    // The panel element carries --dsh-sidebar-width inline (SidebarRight.tsx);
    // docked items slide by it while their contents stay put, so a width
    // change of the closed panel does not restyle tab content.
    expect(css).toMatch(new RegExp(String.raw`\.panel \[data-dockkit-content\],\s*`
      + String.raw`\.panel \[data-dockkit-empty\] > \[data-dockkit-pane\]\s*\{\s*--dsh-sidebar-width: initial;`))
  })
})
