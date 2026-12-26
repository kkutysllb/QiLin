import { afterEach, describe, expect, it, vi } from 'vitest'
import { bundledOfficialPreviews, officialPreviewFile, type OfficialPreviewMap } from '../src/client/official-previews.ts'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('official preview convention lookup', () => {
  it('returns an empty map when the build-time define is absent and reads it when present', () => {
    expect(bundledOfficialPreviews()).toEqual({})
    const map: OfficialPreviewMap = { '@qilin-agent/experimental-forge-bundle': { default: true, zh: true } }
    vi.stubGlobal('__QILIN_OFFICIAL_PREVIEWS__', map)
    expect(bundledOfficialPreviews()).toEqual(map)
  })

  it('selects preview.zh.svg for Chinese locales and falls back to preview.svg or zh-only', () => {
    const previews: OfficialPreviewMap = {
      '@qilin-agent/both': { default: true, zh: true },
      '@qilin-agent/default-only': { default: true },
      '@qilin-agent/zh-only': { zh: true },
      '@qilin-agent/empty': {},
    }
    expect(officialPreviewFile('@qilin-agent/both', 'zh-CN', previews)).toBe('preview.zh.svg')
    expect(officialPreviewFile('@qilin-agent/both', 'zh', previews)).toBe('preview.zh.svg')
    expect(officialPreviewFile('@qilin-agent/both', 'en-US', previews)).toBe('preview.svg')
    expect(officialPreviewFile('@qilin-agent/default-only', 'zh-CN', previews)).toBe('preview.svg')
    expect(officialPreviewFile('@qilin-agent/zh-only', 'en', previews)).toBe('preview.zh.svg')
    expect(officialPreviewFile('@qilin-agent/empty', 'en', previews)).toBeUndefined()
    expect(officialPreviewFile('@qilin-agent/unknown', 'en', previews)).toBeUndefined()
  })
})
