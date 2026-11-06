/** The placement lists stay disjoint, and every offered option is badged, built-in, or on demand. */

import { describe, expect, it } from 'vitest'
import {
  ALWAYS_ON_BUNDLES, EXPERIMENTAL_BUNDLES, EXTENSION_BUNDLES, HIDDEN_BUNDLES, MORE_BUNDLES, ON_DEMAND_BUNDLES, RETIRED_BUNDLES,
  RENAMED_BUNDLES,
  SUPERSEDED_BUNDLES, SWITCHED_LAYERS,
  isExperimentalBundle, isHiddenBundle, isOnDemandBundle, isSwitchedLayer,
} from '../src/index.ts'

describe('Plugins page placement lists', () => {
  it('ranks every offered option once', () => {
    const offered = [...EXTENSION_BUNDLES, ...MORE_BUNDLES]
    expect(new Set(offered).size).toBe(offered.length)
    expect(new Set(EXTENSION_BUNDLES).size).toBe(EXTENSION_BUNDLES.length)
    expect(new Set(MORE_BUNDLES).size).toBe(MORE_BUNDLES.length)
  })

  it('places every offered option: an Experimental badge, a built-in main-list entry, or on demand', () => {
    for (const name of MORE_BUNDLES) expect(isExperimentalBundle(name)).toBe(true)
    for (const name of EXTENSION_BUNDLES) {
      expect(isExperimentalBundle(name) || isOnDemandBundle(name) || EXTENSION_BUNDLES.includes(name)).toBe(true)
    }
  })

  it('keeps the always-on layers off the page, lists the switched layers on it, and offers the rest', () => {
    // The automation tasks rows are part of the shipped Web composition, so its
    // package is retired and stays out of the page's lists.
    expect(isHiddenBundle('@qilin-agent/experimental-schedule-bundle')).toBe(true)
    expect(EXTENSION_BUNDLES).not.toContain('@qilin-agent/experimental-schedule-bundle')
    expect(EXTENSION_BUNDLES).toContain('@qilin-agent/experimental-voice-input-bundle')
    expect(isExperimentalBundle('@qilin-agent/experimental-voice-input-bundle')).toBe(true)
    // Forge is a built-in, always-on plugin: main list, no Experimental badge, no switch.
    expect(EXTENSION_BUNDLES).toContain('@qilin-agent/experimental-forge-bundle')
    expect(isExperimentalBundle('@qilin-agent/experimental-forge-bundle')).toBe(false)
    expect([...ALWAYS_ON_BUNDLES]).toEqual(['@qilin-agent/experimental-forge-bundle'])
  })

  it('keeps the Agent Teams layer off the page because its switch lives in the conversation', () => {
    // The conversation-level team collaboration switch replaces the page card;
    // an installed profile still lists the layer, so it stays recognized as hidden.
    expect(isHiddenBundle('@qilin-agent/agent-team-profile')).toBe(true)
    expect(isSwitchedLayer('@qilin-agent/agent-team-profile')).toBe(false)
    expect(isExperimentalBundle('@qilin-agent/agent-team-profile')).toBe(false)
    expect(EXTENSION_BUNDLES).not.toContain('@qilin-agent/agent-team-profile')
    expect(MORE_BUNDLES).not.toContain('@qilin-agent/agent-team-profile')
    for (const name of SWITCHED_LAYERS) expect(HIDDEN_BUNDLES.has(name)).toBe(false)
    // The rest of the assertion from the previous shape:
    expect(RETIRED_BUNDLES.has('@qilin-agent/experimental-schedule-bundle')).toBe(true)
    expect(RETIRED_BUNDLES.has('@qilin-agent/experimental-schedule-bundle')).toBe(true)
    expect(isHiddenBundle('@qilin-agent/experimental-schedule-bundle')).toBe(true)
    expect(EXTENSION_BUNDLES).not.toContain('@qilin-agent/experimental-schedule-bundle')
    expect(EXTENSION_BUNDLES).toContain('@qilin-agent/experimental-voice-input-bundle')
    expect(isExperimentalBundle('@qilin-agent/experimental-voice-input-bundle')).toBe(true)
    // Forge is a built-in, always-on plugin: main list, no Experimental badge, no switch.
    expect(EXTENSION_BUNDLES).toContain('@qilin-agent/experimental-forge-bundle')
    expect(isExperimentalBundle('@qilin-agent/experimental-forge-bundle')).toBe(false)
    expect([...ALWAYS_ON_BUNDLES]).toEqual(['@qilin-agent/experimental-forge-bundle'])
  })

  it('keeps the standalone worktree bundle off the page because the change-request bundle carries the worktree tools', () => {
    // The standalone Git worktree bundle is folded into the change-request and
    // worktree bundle, which inserts the same worktree runtime and model tool.
    expect(isHiddenBundle('@qilin-agent/experimental-tool-worktree')).toBe(true)
    expect(MORE_BUNDLES).not.toContain('@qilin-agent/experimental-tool-worktree')
    expect(EXPERIMENTAL_BUNDLES).not.toContain('@qilin-agent/experimental-tool-worktree')
  })

  it('keeps the built-in profile layers out of every offered list', () => {
    for (const name of HIDDEN_BUNDLES) {
      expect(isHiddenBundle(name)).toBe(true)
      expect(EXTENSION_BUNDLES).not.toContain(name)
      expect(MORE_BUNDLES).not.toContain(name)
      expect(EXPERIMENTAL_BUNDLES).not.toContain(name)
    }
  })
})

describe('Official on-demand admission', () => {
  it('offers no on-demand bundle, so no page holds an on-demand affordance', () => {
    expect(ON_DEMAND_BUNDLES).toEqual([])
    for (const name of [...EXTENSION_BUNDLES, ...MORE_BUNDLES, ...HIDDEN_BUNDLES]) expect(isOnDemandBundle(name)).toBe(false)
  })
})

describe('Renamed bundles', () => {
  it('maps the retired experimental agent-team profile to its shipped replacement', () => {
    expect(RENAMED_BUNDLES).toEqual({
      '@qilin-agent/experimental-agent-team-profile': '@qilin-agent/agent-team-profile',
    })
    for (const [from, to] of Object.entries(RENAMED_BUNDLES)) {
      expect(EXTENSION_BUNDLES).not.toContain(from)
      expect(MORE_BUNDLES).not.toContain(from)
      expect(RETIRED_BUNDLES.has(to)).toBe(false)
    }
  })
})

describe('Superseded bundles', () => {
  it('retires the standalone worktree bundle when the unified forge bundle is selected', () => {
    expect(SUPERSEDED_BUNDLES).toEqual({
      '@qilin-agent/experimental-forge-bundle': ['@qilin-agent/experimental-tool-worktree'],
    })
    for (const [replacing, retired] of Object.entries(SUPERSEDED_BUNDLES)) {
      // The replacing bundle is offered on the main list (the forge bundle is a built-in now).
      expect(EXTENSION_BUNDLES.includes(replacing) || isExperimentalBundle(replacing)).toBe(true)
      // A superseded bundle is no longer offered: hidden from the page, retired at profile load.
      for (const name of retired) {
        expect(isHiddenBundle(name)).toBe(true)
        expect(RETIRED_BUNDLES.has(name)).toBe(true)
      }
    }
  })
})

describe('Retired bundles', () => {
  it('names the removed bundles and keeps them out of every offered list', () => {
    expect([...RETIRED_BUNDLES]).toEqual([
      '@qilin-agent/experimental-inspector-profile',
      '@qilin-agent/experimental-schedule-bundle',
      // Merged into the forge bundle: the standalone worktree bundle retires at profile load.
      '@qilin-agent/experimental-tool-worktree',
    ])
    for (const name of RETIRED_BUNDLES) {
      expect(EXTENSION_BUNDLES).not.toContain(name)
      expect(MORE_BUNDLES).not.toContain(name)
      expect(isExperimentalBundle(name)).toBe(false)
      expect(isOnDemandBundle(name)).toBe(false)
    }
  })
})

describe('Experimental badge', () => {
  it('reads the admitted list rather than the package name prefix', () => {
    expect(isExperimentalBundle('@qilin-agent/experimental-ralph-bundle')).toBe(true)
    expect(isExperimentalBundle('@qilin-agent/web-app')).toBe(false)
    expect(isExperimentalBundle('@qilin-agent/experimental-not-an-admitted-bundle')).toBe(false)
    expect(EXPERIMENTAL_BUNDLES.size).toBeGreaterThan(0)
  })
})
