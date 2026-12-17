/**
 * The Session panel's stylesheet as CSS text. jsdom has no layout, so the
 * component suite cannot show that the dock probe is 1px wide exactly from
 * the gutter that holds the docked panel, or that marked rows get one
 * geometry; this reads the declarations and evaluates the docking ones for
 * gutters around that boundary. QiLin's Conversation body makes no room for
 * the panel, so the gutter is the probe's only input.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/SessionPanel.module.css', import.meta.url)), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')

/** The selector as a pattern that accepts any whitespace around its commas. */
const selectorPattern = (selector: string): string =>
  selector.split(',').map(part => part.trim().replace(/[.[\]():*+^$\\'=]/g, '\\$&')).join('\\s*,\\s*')

/** Parse one declaration block, with whitespace collapsed. */
function parseBlock(block: string): Record<string, string> {
  const entries = block.split(';').map(part => part.trim()).filter(Boolean).map((part): [string, string] => {
    const colon = part.indexOf(':')
    return [part.slice(0, colon).trim(), part.slice(colon + 1).replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').trim()]
  })
  return Object.fromEntries(entries)
}

/** Declarations of the rule with exactly this selector list, with whitespace collapsed. */
function declarationsOf(selector: string): Record<string, string> {
  const rule = new RegExp(`(?:^|[{}])\\s*${selectorPattern(selector)}\\s*\\{([^{}]*)\\}`).exec(css)
  if (rule === null) throw new Error(`SessionPanel.module.css has no \`${selector}\` rule`)
  return parseBlock(rule[1] ?? '')
}

/**
 * The rules whose selector list has this selector as one of its members, in source order.
 * @param selector - one complex selector.
 * @returns each rule's source offset and declarations.
 */
function rulesWith(selector: string): { at: number; declarations: Record<string, string> }[] {
  const pattern = new RegExp(`(?:^|[{},])\\s*${selectorPattern(selector)}\\s*(?:,[^{}]*)?\\{([^{}]*)\\}`, 'g')
  const rules = [...css.matchAll(pattern)].map((rule) => {
    const start = css.lastIndexOf('}', rule.index) + 1
    return { at: start, declarations: parseBlock(rule[1] ?? '') }
  })
  if (rules.length === 0) throw new Error(`SessionPanel.module.css has no rule listing \`${selector}\``)
  return rules
}

const px = (value: string | undefined): number => {
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value ?? '')
  if (match === null) throw new Error(`not a px length: ${String(value)}`)
  return Number(match[1])
}

describe('SessionPanel.module.css docking geometry', () => {
  const metrics = declarationsOf('.panel, .dockProbe')
  const clear = px(metrics['--panel-clear'])
  const edge = px(metrics['--panel-edge'])
  const minWidth = px(metrics['--panel-min-width'])

  it('derives the docked width and the dock probe from one set of metrics', () => {
    expect([clear, edge, minWidth]).toEqual([40, 8, 300])
    const panel = declarationsOf('.panel')
    expect(panel['right']).toBe('var(--panel-edge)')
    expect(panel['width']).toBe(
      'clamp(var(--panel-min-width), calc(var(--dsh-chat-aside-gutter, 0px) - var(--panel-clear) - var(--panel-edge)), 360px)',
    )
    const probe = declarationsOf('.dockProbe')
    expect(probe['width']).toBe(
      'calc(var(--dsh-chat-aside-gutter, 0px) - var(--panel-clear) - var(--panel-edge) - var(--panel-min-width) + 1px)',
    )
    expect(probe['max-width']).toBe('1px')
  })

  it('reads the gutter alone: QiLin\'s Conversation body makes no room for the panel', () => {
    // No reserve step and no request on the Conversation body: the panel docks only where the
    // gutter between the transcript column and the end edge already holds it, and shows as the overlay elsewhere.
    expect(css).not.toContain('--dsh-session-panel-reserve-room')
    expect(css).not.toContain('--dsh-chat-end-reserve')
    expect(css).not.toContain('[data-conversation-content')
    expect(Object.keys(metrics)).toEqual(['--panel-clear', '--panel-edge', '--panel-min-width'])
  })

  it('makes the probe 1px wide exactly from the gutter that holds the panel at its minimum width', () => {
    // The declarations above, evaluated: a width below 0 is used as 0, and max-width caps the probe at 1px.
    const probeWidth = (gutter: number): number => Math.min(1, Math.max(0, gutter - clear - edge - minWidth + 1))
    const dockedWidth = (gutter: number): number => Math.min(360, Math.max(minWidth, gutter - clear - edge))
    expect([probeWidth(0), probeWidth(347), probeWidth(347.5), probeWidth(348), probeWidth(900)]).toEqual([0, 0, 0.5, 1, 1])
    // At the first gutter that docks, the panel is at its minimum width and keeps both clearances.
    expect(dockedWidth(348)).toBe(minWidth)
    expect(348 - dockedWidth(348) - edge).toBe(clear)
    expect([dockedWidth(377), dockedWidth(500)]).toEqual([329, 360])
  })

  it('reads the published composer and viewport heights in the panel box only, resetting them below it', () => {
    expect(declarationsOf('.panel')['max-height'])
      .toBe('calc(var(--dsh-conversation-viewport-height, 100dvh) - var(--dsh-composer-height, 152px) - 24px)')
    // The lengths the Conversation publishes for live layout, reset below the box that reads them.
    expect(declarationsOf('.panel > .section')).toEqual({
      '--dsh-composer-height': 'initial',
      '--dsh-conversation-viewport-height': 'initial',
      '--dsh-chat-end-inset': 'initial',
    })
    // Sections are the panel's only children, and no other rule in this sheet reads either measurement.
    expect(css.match(/var\(--dsh-(?:composer-height|conversation-viewport-height)/g)).toHaveLength(2)
  })

  it('keeps the probe out of sight, out of the layout flow, and away from the pointer', () => {
    expect(declarationsOf('.dockProbe')).toMatchObject({
      'position': 'absolute', 'height': '0', 'visibility': 'hidden', 'pointer-events': 'none',
    })
  })

  it('floats the overlay narrower than the docked panel, at the same edge inset', () => {
    expect(declarationsOf(".panel[data-session-panel='overlay']")['width']).toBe('min(280px, calc(100% - 2 * var(--panel-edge)))')
  })
})

describe('SessionPanel.module.css section reordering', () => {
  it('gives the drag handle the grab cursor and lays it over the end of the title row, while the title toggle handles collapse', () => {
    expect(declarationsOf('.head')).toMatchObject({ position: 'relative', '--section-fold-opacity': '0' })
    expect(declarationsOf('.headToggle')).toMatchObject({ cursor: 'pointer' })
    expect(declarationsOf('.headToggle::after')).toMatchObject({ position: 'absolute', inset: '0' })
    expect(declarationsOf('.section[data-section-collapsed] > .body')).toEqual({ display: 'none' })
    expect(declarationsOf('.headFoldIcon')).toMatchObject({ opacity: 'var(--section-fold-opacity)', 'pointer-events': 'none' })
    // Out of the row's flow: 2px in and 24px wide puts its center 14px from the row's end, the rows' More column.
    expect(declarationsOf('.grip')).toMatchObject({
      'position': 'absolute', 'top': '0', 'right': '2px', 'z-index': '1', 'width': '24px', 'height': '24px',
      'color': 'var(--qilin-alias-label-tertiary)', 'opacity': '0',
      'cursor': 'var(--section-grip-cursor)', 'pointer-events': 'var(--section-grip-pointer-events)',
    })
  })

  it('shows the handle in place of the trailing content on title-row hover and reveals the fold icon outside the handle', () => {
    expect(declarationsOf('.section[data-dragging] .grip')).toEqual({ opacity: '1' })
    // Hidden, not removed: the trailing content keeps its box, so the title beside it does not move.
    expect(declarationsOf('.section[data-dragging] > .head > .actions')).toEqual({ visibility: 'hidden' })
    // The pointer rules stay inside the hover media query, so a touch that latches hover shows no handle.
    // A title row without a handle, Environment's, keeps its trailing content on hover.
    const hover = [...css.matchAll(/@media \(hover: hover\) \{([\s\S]*?)\n\}/g)].map(block => block[1]).join('\n')
    expect(hover).toMatch(/\.head:hover > \.grip \{\s*opacity: var\(--section-grip-opacity\);/)
    expect(hover).toMatch(/\.head:hover:has\(> \.grip\) > \.actions \{\s*visibility: var\(--section-trailing-visibility\);/)
    expect(hover).toMatch(new RegExp(
      '\\.head:hover:not\\(:has\\(> \\.grip:hover\\)\\)'
      + ":not\\(:has\\(> \\.actions :where\\(button, a, \\[role='button'\\]\\):hover\\)\\) \\{\\s*--section-fold-opacity: 1;",
    ))
  })

  it('plays the entrance and the exit only on a panel that carries the mark', () => {
    const motion = '160ms cubic-bezier(0.4, 0, 0.2, 1)'
    expect(declarationsOf('.panel')['animation']).toBeUndefined()
    expect(declarationsOf(".panel[data-session-panel-motion='enter']")).toEqual({ animation: `dsh-session-panel-enter ${motion}` })
    // The exit holds its last frame until the panel is removed, and a leaving panel takes no presses.
    expect(declarationsOf(".panel[data-session-panel-motion='exit']")).toEqual({
      'animation': `dsh-session-panel-exit ${motion} forwards`, 'pointer-events': 'none',
    })
    // The moving mark stays the only signal; the scrollport and the aside layer watch the probe in their own
    // stylesheets, so this one publishes nothing on the Conversation body while the panel moves.
    expect(css).not.toContain('data-session-panel-moving')
    expect(css).not.toContain('--dsh-chat-end-reserve-transition')
    // The two keyframes mirror each other: transparent at the scrollport's end edge, the panel's own edge inset away,
    // so the slide never puts the panel past that edge.
    const frames = (name: string): string => (new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`).exec(css)?.[1] ?? '').replace(/\s+/g, ' ').trim()
    expect(frames('dsh-session-panel-enter'))
      .toBe('from { opacity: 0; transform: translateX(var(--panel-edge)); } to { opacity: 1; transform: translateX(0); }')
    expect(frames('dsh-session-panel-exit'))
      .toBe('from { opacity: 1; transform: translateX(0); } to { opacity: 0; transform: translateX(var(--panel-edge)); }')
  })

  it('dims the dragged section and draws the landing line on the edge of the section under the pointer', () => {
    expect(declarationsOf('.section')['position']).toBe('relative')
    expect(declarationsOf('.section[data-dragging]')).toEqual({ opacity: '0.5' })
    expect(declarationsOf('.section[data-drop-target]::after')).toMatchObject({
      'position': 'absolute', 'height': '2px', 'background': 'var(--qilin-alias-state-business-primary)', 'pointer-events': 'none',
    })
    expect(declarationsOf(".section[data-drop-target='before']::after")).toEqual({ top: '-1px' })
    expect(declarationsOf(".section[data-drop-target='after']::after")).toEqual({ bottom: '-2px' })
  })
})

describe('SessionPanel.module.css row rules', () => {
  /** A rule for marked row markup: `.panel :where(<row selector>)<tail>`. */
  const row = (inner: string, tail = ''): Record<string, string> => rulesWith(`.panel :where(${inner})${tail}`)[0]!.declarations
  /** Source offset of the first rule listing `.panel :where(<row selector>)<tail>`. */
  const rowAt = (inner: string, tail = ''): number => rulesWith(`.panel :where(${inner})${tail}`)[0]!.at

  it('lays a marked row out as one 28px line with the icon and the menu on fixed columns', () => {
    expect(row('[data-session-panel-row]')).toMatchObject({
      'display': 'flex', 'align-items': 'center', 'gap': '8px', 'min-height': '28px', 'padding': '0 6px',
    })
    expect(row("[data-session-panel-row] > [data-row-part='body']")).toMatchObject({ flex: '1 1 auto', height: '28px', gap: '8px' })
    // 6px of padding and half of the 16px box put the icon's center 14px from the row's start, and the menu's from its end.
    expect(row("[data-session-panel-row] [data-row-part='icon']")).toMatchObject({ width: '16px', height: '16px', flex: 'none' })
    expect(row("[data-session-panel-row] > [data-row-part='menu']")).toMatchObject({ 'width': '16px', 'justify-content': 'center' })
    expect(row("[data-session-panel-row] [data-row-part='content']")).toMatchObject({
      'overflow': 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap',
    })
  })

  it('grows a row with a detail line and keeps the icon level with the first line', () => {
    const tall = "[data-session-panel-row] > [data-row-part='body']:has([data-row-part='detail'])"
    expect(row(tall)).toEqual({ 'align-items': 'flex-start', 'height': 'auto', 'padding': '4px 0' })
    expect(row(`${tall} > [data-row-part='icon']`)).toEqual({ height: '20px' })
    expect(row("[data-session-panel-row] [data-row-part='lines']")).toMatchObject({ 'display': 'flex', 'flex-direction': 'column', 'min-width': '0' })
    expect(row("[data-session-panel-row] [data-row-part='detail']")).toMatchObject({
      'color': 'var(--qilin-alias-label-tertiary)', 'font-size': '12px', 'line-height': '17px', 'text-overflow': 'ellipsis', 'white-space': 'nowrap',
    })
    // The two-line rules follow the one-line ones they adjust, since every rule for a part has the same specificity.
    expect(rowAt(tall)).toBeGreaterThan(rowAt("[data-session-panel-row] > button[data-row-part='body']"))
    expect(rowAt(`${tall} > [data-row-part='icon']`)).toBeGreaterThan(rowAt("[data-session-panel-row] [data-row-part='icon']"))
  })

  it('makes a button body the action of the whole row and rings the row when it has keyboard focus', () => {
    expect(row("[data-session-panel-row] > button[data-row-part='body']", '::after')).toMatchObject({ position: 'absolute', inset: '0' })
    expect(row("[data-session-panel-row] > [data-row-part='trailing'], [data-session-panel-row] > [data-row-part='menu']"))
      .toMatchObject({ 'position': 'relative', 'z-index': '1' })
    expect(row("[data-session-panel-row]:has(> button[data-row-part='body']:focus-visible)")['outline-offset']).toBe('-2px')
  })

  it('gives a plain button in the menu a 24px target and a tertiary glyph without a fill', () => {
    expect(row("[data-session-panel-row] > [data-row-part='menu']", ' button')).toMatchObject({
      width: '24px', height: '24px', margin: '-4px', background: 'transparent', color: 'var(--qilin-alias-label-tertiary)',
    })
  })

  it('highlights only a row with an action or a menu that renders something, and keeps an open menu and its row shown', () => {
    const menu = "> [data-row-part='menu']"
    const emptyFactory = '> [data-slot-factory]:only-child:empty'
    const interactive = "[data-session-panel-row]:hover:is(:has(> button[data-row-part='body']), "
      + `:has(${menu}:not(:empty)):not(:has(${menu} ${emptyFactory})))`
    expect(row(`[data-session-panel-row] ${menu}:is(:empty, :has(${emptyFactory}))`)).toEqual({ display: 'none' })
    // Only an open control in the menu part keeps the row highlighted; an expanded body button does not.
    expect(row("[data-session-panel-row]:has(> [data-row-part='menu'] [aria-expanded='true'])"))
      .toEqual({ background: 'var(--qilin-alias-interactive-bg-hover)' })
    expect(css).not.toMatch(/:has\(\[aria-expanded='true'\]\)\)\s*\{\s*background/)
    expect(row("[data-session-panel-row] > [data-row-part='menu']:has([aria-expanded='true'])")['opacity']).toBe('1')
    // Hover rules stay inside the hover media query, where the menu hides until the row is hovered or focused.
    const hover = [...css.matchAll(/@media \(hover: hover\) \{([\s\S]*?)\n\}/g)].map(block => block[1]).join('\n')
    const flatHover = hover.replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')')
    expect(flatHover).toContain(`.panel :where(${interactive}), .fold:where(:hover) { background: var(--qilin-alias-interactive-bg-hover); }`)
    expect(hover).toMatch(/\[data-row-part='menu'\]\) \{\s*opacity: 0;/)
    expect(css.replace(/@media \(hover: hover\) \{[\s\S]*?\n\}/g, '')).not.toContain(':hover')
  })

  it('sets a fold control in the quiet type of the section counts with a 14px chevron, darker on hover and keyboard focus', () => {
    const fold = rulesWith('.fold').at(-1)!
    expect(fold.declarations).toEqual({
      'color': 'var(--qilin-alias-label-tertiary)', 'font': 'var(--qilin-font-xxs-12)', 'font-variant-numeric': 'tabular-nums',
    })
    const chevron = rulesWith(".fold :where([data-row-part='icon']) svg")[0]!
    expect(chevron.declarations).toEqual({ width: '14px', height: '14px' })
    expect(rulesWith('.fold:where(:has(> button:focus-visible))')[0]!.declarations).toEqual({ color: 'var(--qilin-alias-label-secondary)' })
    expect(rulesWith('.fold:where(:hover)').at(-1)!.declarations).toEqual({ color: 'var(--qilin-alias-label-secondary)' })
    // The fold rules follow the row rules they adjust, since every rule for a part has the same specificity.
    expect(fold.at).toBeGreaterThan(rowAt('[data-session-panel-row]'))
    expect(chevron.at).toBeGreaterThan(rowAt("[data-session-panel-row] [data-row-part='icon']", ' svg'))
  })

  it('lists the fold control by its own class in each row rule it needs, since a section of another package renders it', () => {
    // One rule per pair: the control gets the same declarations at the same specificity and order as a marked row,
    // without depending on the `.panel` ancestor.
    const pairs: [inner: string, tail: string, own: string][] = [
      ['[data-session-panel-row]', '', '.fold'],
      ["[data-session-panel-row] > [data-row-part='body']", '', ".fold > :where([data-row-part='body'])"],
      ["[data-session-panel-row] > button[data-row-part='body']", '', ".fold > :where(button[data-row-part='body'])"],
      ["[data-session-panel-row] > button[data-row-part='body']", '::after', ".fold > :where(button[data-row-part='body'])::after"],
      ["[data-session-panel-row] > button[data-row-part='body']:focus-visible", '', ".fold > :where(button[data-row-part='body']:focus-visible)"],
      ["[data-session-panel-row]:has(> button[data-row-part='body']:focus-visible)", '', ".fold:where(:has(> button[data-row-part='body']:focus-visible))"],
      ["[data-session-panel-row] [data-row-part='icon']", '', ".fold :where([data-row-part='icon'])"],
      ["[data-session-panel-row] [data-row-part='content']", '', ".fold :where([data-row-part='content'])"],
      ["[data-session-panel-row]:has(> button[data-row-part='body']:active)", '', ".fold:where(:has(> button[data-row-part='body']:active))"],
    ]
    for (const [inner, tail, own] of pairs) expect(rulesWith(own)[0]!.at).toBe(rowAt(inner, tail))
  })
})

describe('ActivitySection.module.css row geometry', () => {
  const activityCss = readFileSync(fileURLToPath(new URL('../src/client/ActivitySection.module.css', import.meta.url)), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')

  function activityRule(selector: string): string {
    const match = new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(activityCss)
    if (match === null) throw new Error(`ActivitySection.module.css has no ${selector} rule`)
    return match[1] ?? ''
  }

  it('lets presses on the decorative chevron and goto arrow reach the row button beneath them', () => {
    expect(activityRule('.chevron,\n.gotoIcon')).toMatch(/pointer-events:\s*none/)
    expect(activityRule('.chevronOpen')).toMatch(/transform:\s*rotate\(180deg\)/)
  })

  it('lifts row-end controls above the row body, drops an empty column, and passes presses through the fallback arrow', () => {
    expect(activityRule('.actions')).toMatch(/position:\s*relative;[\s\S]*z-index:\s*1;/)
    expect(activityRule('.actions:has(> [data-slot]:empty)')).toMatch(/display:\s*none/)
    expect(activityRule(".actions:has(> [data-slot] > [data-activity-action='goto'])")).toMatch(/pointer-events:\s*none/)
    const button = activityRule('.actions :where(button)')
    expect(button).toMatch(/width:\s*24px;[\s\S]*height:\s*24px;[\s\S]*margin:\s*-4px;/)
    expect(button).toMatch(/color:\s*var\(--qilin-alias-label-tertiary\)/)
  })

  it('keeps an activity row on one 28px line, with the stop target overhanging it', () => {
    expect(activityRule('.rowLine')).toMatch(/min-height:\s*28px/)
    expect(activityRule('.rowLine')).toMatch(/padding:\s*4px 6px/)
    expect(activityRule('.text')).toMatch(/line-height:\s*20px/)
    expect(activityRule('.stop')).toMatch(/height:\s*24px/)
    expect(activityRule('.stop')).toMatch(/margin:\s*-2px -4px/)
  })

  it('keeps the 28px line while the stop control is armed or failed, its pill filling the row padding', () => {
    const pill = activityRule('.stopArmed,\n.stopFailed')
    expect(pill).toMatch(/height:\s*20px/)
    expect(pill).toMatch(/margin:\s*0;/)
    expect(pill).toMatch(/padding:\s*0 6px/)
    expect(activityRule('.stopLabel')).toMatch(/line-height:\s*18px/)
  })

  it('ellipsizes long item names, aligns the fold toggle icon and label with rows above, and separates expanded content', () => {
    const text = activityRule('.text')
    expect(text).toMatch(/overflow:\s*hidden/)
    expect(text).toMatch(/text-overflow:\s*ellipsis/)
    expect(text).toMatch(/white-space:\s*nowrap/)
    expect(activityRule('.foldRow')).toMatch(/padding:\s*2px 6px 0/)
    expect(activityRule('.foldButton')).toMatch(/gap:\s*8px/)
    expect(activityRule('.foldButton')).toMatch(/background:\s*transparent/)
    expect(activityRule('.foldIcon')).toMatch(/width:\s*16px/)
    expect(activityRule('.foldIcon')).toMatch(/height:\s*16px/)
    expect(activityRule('.content')).toMatch(/margin-top:\s*2px/)
  })
})
