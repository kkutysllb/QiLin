// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import * as primitives from '@qilin-agent/client-ui-primitives'
import * as v2Icons from '../src/icons/v2/index.tsx'
import {
  IconAlarmClockOutlineRegular, IconApiOutlineRegular, IconArchiveOutlineRegular, IconFolderCloseRegular,
  IconGoalOutlineRegular, IconSendOutlineRegular,
} from '@qilin-agent/client-ui-primitives'

afterEach(cleanup)

// Icon components all share the IconProps signature; the barrel also exports
// non-icon atoms (different props shapes), so filter by prefix BEFORE typing.
// The 24-grid set shares the Icon prefix but owns its own contract in
// icons-v2.client.spec.tsx, so this suite counts only the 16-grid glyphs.
const v2Names = new Set(Object.keys(v2Icons))
const icons = Object.fromEntries(
  Object.entries(primitives).filter(([name]) => name.startsWith('Icon') && !v2Names.has(name)),
) as Record<string, (p: primitives.IconProps) => React.JSX.Element>
const iconNames = Object.keys(icons)

describe('product icon set', () => {
  it('exports regular and medium variants for all 117 public glyphs', () => {
    expect(iconNames.length).toBe(234)
    expect(iconNames.some(name => /\d+$/.test(name))).toBe(false)
    const regular = iconNames.filter(name => name.endsWith('Regular')).map(name => name.slice(0, -'Regular'.length))
    const medium = iconNames.filter(name => name.endsWith('Medium')).map(name => name.slice(0, -'Medium'.length))
    expect(medium.sort()).toEqual(regular.sort())
    expect(iconNames).toEqual(expect.arrayContaining([
      'IconMicrophoneOutlineRegular',
      'IconPlanOutlineRegular', 'IconCompactOutlineRegular', 'IconShieldOutlineRegular', 'IconDeliverDocRegular',
      'IconWarningTriangleOutlineRegular', 'IconCompareSplitOutlineRegular', 'IconCloseCircleFillRegular',
      'IconHubOutlineRegular',
    ]))
  })

  it('draws the circled close as one currentColor knockout path in both weights', () => {
    // A filled disc with the cross cut out of it (even-odd), so the cross shows
    // the surface behind the glyph on any background instead of a second color.
    for (const Icon of [primitives.IconCloseCircleFillRegular, primitives.IconCloseCircleFillMedium]) {
      const { container, unmount } = render(<Icon />)
      const paths = container.querySelectorAll('path')
      expect(paths).toHaveLength(1)
      expect(paths[0]!.getAttribute('fill')).toBe('currentColor')
      expect(paths[0]!.getAttribute('fill-rule')).toBe('evenodd')
      expect(paths[0]!.getAttribute('stroke')).toBeNull()
      expect(container.querySelector('svg')!.getAttribute('width')).toBe('16')
      unmount()
    }
  })

  it('exports the shield contour and regular stroke for composite glyphs', () => {
    const { container } = render(<primitives.IconShieldOutlineRegular />)
    expect(container.querySelector('path')?.getAttribute('d')).toBe(primitives.SHIELD_OUTLINE_PATH)
    expect(container.querySelector('svg')?.getAttribute('stroke-width')).toBe(String(primitives.ICON_REGULAR_STROKE))
  })

  it.each(iconNames)('%s renders an svg with currentColor fills and no hardcoded palette', (name) => {
    const Icon = icons[name]!
    const { container } = render(<Icon />)
    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    const markup = container.innerHTML
    expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}"/)
    expect(markup).toContain('currentColor')
  })

  it('size and className props land on the root svg', () => {
    const { container } = render(<IconSendOutlineRegular size={20} className="x" />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('width')).toBe('20')
    expect(svg.getAttribute('height')).toBe('20')
    expect(svg.classList.contains('x')).toBe(true)
  })

  it('uses 1px regular and 1.3px medium strokes', () => {
    const regular = render(<primitives.IconSearchOutlineRegular />)
    expect(regular.container.querySelector('svg')?.getAttribute('stroke-width')).toBe('1')
    const medium = render(<primitives.IconSearchOutlineMedium />)
    expect(medium.container.querySelector('svg')?.getAttribute('stroke-width')).toBe('1.3')
  })

  it('exports regular and medium permission glyphs', () => {
    const pairs = [
      [primitives.PermissionIconReadOnlyRegular, primitives.PermissionIconReadOnlyMedium],
      [primitives.PermissionIconWorkspaceWriteRegular, primitives.PermissionIconWorkspaceWriteMedium],
      [primitives.PermissionIconFullAccessRegular, primitives.PermissionIconFullAccessMedium],
      [primitives.PermissionIconAutoReviewRegular, primitives.PermissionIconAutoReviewMedium],
    ] as const
    for (const [Regular, Medium] of pairs) {
      const regular = render(<Regular />)
      expect(regular.container.querySelector('svg')?.getAttribute('stroke-width')).toBe('1')
      regular.unmount()
      const medium = render(<Medium />)
      expect(medium.container.querySelector('svg')?.getAttribute('stroke-width')).toBe('1.3')
      medium.unmount()
    }
  })

  it('exports both weights for every reference kind', () => {
    for (const kind of ['session', 'file', 'folder', 'browser-tab'] as const) {
      const regular = render(<primitives.ReferenceIconRegular kind={kind} />)
      expect(regular.container.querySelector('svg')?.getAttribute('stroke-width')).toBe('1')
      regular.unmount()
      const medium = render(<primitives.ReferenceIconMedium kind={kind} />)
      expect(medium.container.querySelector('svg')?.getAttribute('stroke-width')).toBe('1.3')
      medium.unmount()
    }
  })

  it('draws a browser-tab reference as a distinct glyph in both weights', () => {
    const regular = render(<primitives.ReferenceIconRegular kind="browser-tab" size={12} className="tab-ref" />)
    const tab = regular.container.querySelector('svg')
    expect(tab?.getAttribute('stroke-width')).toBe('1')
    expect(tab?.getAttribute('width')).toBe('12')
    expect(tab?.getAttribute('class')).toBe('tab-ref')
    const file = render(<primitives.ReferenceIconRegular kind="file" size={12} />)
    expect(tab?.innerHTML).not.toBe(file.container.querySelector('svg')?.innerHTML)
    regular.unmount()
    file.unmount()
    const medium = render(<primitives.ReferenceIconMedium kind="browser-tab" />)
    expect(medium.container.querySelector('svg')?.getAttribute('stroke-width')).toBe('1.3')
    medium.unmount()
  })

  it('each glyph defaults to its own drawn size, not one set-wide default', () => {
    const api = render(<IconApiOutlineRegular />)
    expect(api.container.querySelector('svg')!.getAttribute('width')).toBe('14')
    const folder = render(<IconFolderCloseRegular />)
    expect(folder.container.querySelector('svg')!.getAttribute('width')).toBe('16')
    const archive = render(<IconArchiveOutlineRegular />)
    expect(archive.container.querySelector('svg')!.getAttribute('width')).toBe('20')
    const alarm = render(<IconAlarmClockOutlineRegular />)
    expect(alarm.container.querySelector('svg')!.getAttribute('width')).toBe('16')
  })

  it('renders reusable goal glyphs without document-global ids', () => {
    const { container } = render(<><IconGoalOutlineRegular /><IconGoalOutlineRegular /></>)
    expect(container.querySelector('[id]')).toBeNull()
    expect(container.querySelector('[clip-path]')).toBeNull()
  })

  it('draws the apps-add tiles closer together in the compact variant', () => {
    const tiles = (compact: boolean) => {
      const { container, unmount } = render(<primitives.IconAppsAddOutlineRegular compact={compact} />)
      const result = [...container.querySelectorAll('rect')].map(rect => `${rect.getAttribute('x')},${rect.getAttribute('y')}`)
      const plus = container.querySelector('path')?.getAttribute('d')
      unmount()
      return { result, plus }
    }
    expect(tiles(false)).toEqual({ result: ['2.25,2.25', '2.25,9.75', '9.75,9.75'], plus: 'M11.75 1.75v5M9.25 4.25h5' })
    expect(tiles(true)).toEqual({ result: ['2.75,2.75', '2.75,9.25', '9.25,9.25'], plus: 'M11.25 2.25v5M8.75 4.75h5' })
  })
})

// QiLin brand marks live in the ui-brand package (seal mark), not in this
// primitives package, so the upstream logo/wordmark suites do not apply here.
