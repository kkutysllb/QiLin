/**
 * Browser theme registry over the `--qilin-*` token stylesheets. The service
 * owns the live theme preference (light/dark/system), resolves `system` through
 * `prefers-color-scheme`, and publishes immutable snapshots; it never touches
 * the DOM — ui-layout's presenter consumes the resolved snapshot. The Host
 * settings scope loads and stores the preference in the user-settings
 * document. The plugin also registers the Appearance and font settings rows
 * into the settings General section — the theme feature owns its own settings
 * surface.
 */
import type { Context as ClientContext } from '@qilin-agent/kylin'
import type { LocalizedText } from '@qilin-agent/package-manifest'
import type { BoundActions, HostObservable, SnapshotSelectorHook } from '@qilin-agent/client-ui-slots'
import type {} from '@qilin-agent/client-ui-theme/client'
// Type-only: the ctx.configForms Context merge. Cross-plugin collaboration
// goes through the service, never a value import (client bundle purity gate).
import type { ConfigForm } from '@qilin-agent/client-ui-settings/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@qilin-agent/client-locale/client'
// Type-only: pulls the SlotRegistry service merge (ctx.slots).
import type {} from '@qilin-agent/client-ui-renderer/client'
import type { AppearanceRowInjected } from './AppearanceRow.tsx'
import { AppearanceRow } from './AppearanceRow.tsx'
import type { FontSettingsInjected } from './FontSettingsGroup.tsx'
import { FontSettingsGroup } from './FontSettingsGroup.tsx'
import { createAppearanceRowStore, createFontRowStore } from './settings-store.ts'
import type { AppearanceSkinOption } from './settings-store.ts'
import { installFontSizeShortcuts } from './font-size-shortcuts.ts'
import { installThemeStyles } from './styles.ts'
import { en, zh, type ThemeKey } from './locales.ts'
import {
  DEFAULT_DENSITY, DEFAULT_FONT_SIZES, DEFAULT_PREFERENCE, DEFAULT_SKIN, DENSITY_FIELD, FONT_FAMILY_FIELDS,
  FONT_ROLES, FONT_SIZE_SPECS, fontFamilyVariable, isDensity, isFontSize, isThemePreference, normalizeFontFamily,
  sectionFontSizes, SKIN_FIELD, THEME_PREFERENCE_FIELD, THEME_SETTINGS_NAMESPACE,
  type Density, type FontFamilies, type FontRole, type FontSizes, type ThemePreference, type ThemeSettings,
} from '../theme-settings.ts'

export type { AppearanceRowComponentProps, AppearanceRowInjected } from './AppearanceRow.tsx'
export type { FontSettingsGroupProps, FontSettingsInjected } from './FontSettingsGroup.tsx'
export type { AppearanceRowState, AppearanceSkinOption, FontRowState } from './settings-store.ts'
export type { ThemeKey } from './locales.ts'

declare module '@qilin-agent/client-ui-slots' {
  interface GlobalStandardProps {
    /**
     * Read the live theme snapshot with an optional selector; the component rerenders when the selected fact changes.
     * Use it when a component's rendered structure depends on the active color scheme or skin; style-only differences
     * stay in `--qilin-*` tokens.
     */
    useTheme: SnapshotSelectorHook<ThemeSnapshot>
  }
}
export type { Density, FontFamilies, FontRole, FontSizes, ThemePreference, ThemeSettings } from '../theme-settings.ts'

/** Namespace owning this feature's settings-row copy. */
export const SETTINGS_NS = 'settings.theme'

declare module '@qilin-agent/client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The Appearance settings row's copy. */
    'settings.theme': ThemeKey
  }
}

/** Theme token dictionary: `--qilin-*` overrides keyed by variable name; dsh-era `--dsw-*` names are canonicalized. */
export type ThemeTokens = Record<string, string>

/**
 * One override-layer token value: both palette modes are mandatory (repeat
 * the same value when the token is scheme-invariant) so an override never
 * goes illegible when the user switches to the other scheme.
 */
export interface ThemeTokenModes {
  /** Value applied while the light base palette is active. */
  light: string
  /** Value applied while the dark base palette is active. */
  dark: string
}

/** Override-layer dictionary: token names to per-mode value pairs. */
export type ThemeTokenOverrides = Record<string, ThemeTokenModes>

/** One selectable theme: id, dark/light semantics, and alias-token overrides. */
export interface ThemeDefinition {
  /** Theme id (the setTheme argument for concrete themes). */
  id: string
  /**
   * Which base palette this theme builds on. The presenter switches
   * `body[data-ds-dark-theme]` from this field — never from the id.
   */
  colorScheme: 'light' | 'dark'
  /** Alias-layer overrides applied as inline CSS variables over the base palette. */
  tokens: ThemeTokens
}

/**
 * One selectable color skin: a named alias-token overlay that is orthogonal to
 * the light/dark preference. Every token states both palette modes; the skin
 * folds under explicit {@link ThemeRuntime.overrideTokens} layers.
 */
export interface ThemeSkin {
  /** Stable id persisted as the user's skin preference (non-empty, unique per registry). */
  id: string
  /** Provider-owned display name, resolved through the registry's language chain. */
  label: LocalizedText
  /** Alias-layer overrides applied as inline CSS variables over the base palette. */
  tokens: ThemeTokenOverrides
}

/** Immutable theme state published on every change. */
export interface ThemeSnapshot {
  /** The persisted preference (may be `system`). */
  preference: ThemePreference
  /** The persisted skin selection; an empty id keeps the platform palette. */
  skin: string
  /** Registered skins in registration order. */
  skins: readonly ThemeSkin[]
  /** Integer px font sizes by role, each within its `FONT_SIZE_SPECS` range (`text` is the conversation content size). */
  fontSizes: FontSizes
  /** Normalized user font lists by role; `''` selects the role's built-in stack. */
  fontFamilies: FontFamilies
  /** Selected surface density over the same type scale. */
  density: Density
  /**
   * The resolved active theme (`system` resolved via prefers-color-scheme)
   * with the selected skin and then the override layers folded into its tokens
   * (layers in seq order, later wins per-token; each value picked for the
   * active color scheme).
   */
  active: ThemeDefinition
  /** Registered themes in registration order. */
  themes: readonly ThemeDefinition[]
  /** Monotonic change counter (registry or active changes). */
  revision: number
}

/** One theme token exposed to pre-definition Cordis inspection. */
export interface ThemeTokenInspection {
  /** Token name accepted by {@link ThemeRuntime.overrideTokens}. */
  name: string
  /** Intended visual role. */
  description: string
  /** CSS value category. */
  valueType: string
  /** Whether override layers must supply both palette modes. */
  requiresLightAndDark: boolean
  /** CSS custom property consumed by UI styles. */
  cssVariable?: string
}

declare module '@qilin-agent/kylin' {
  interface Context {
    theme: ThemeRuntime
  }
  interface Events {
    /**
     * Theme state changed (preference switched, registry updated, or the OS
     * color scheme changed while the preference is `system`).
     * @param snapshot - Current immutable theme snapshot.
     * @mode emit
     */
    'theme/change'(snapshot: ThemeSnapshot): void
  }
}

const BUILTIN_THEMES: readonly ThemeDefinition[] = Object.freeze([
  Object.freeze({ id: 'light', colorScheme: 'light' as const, tokens: Object.freeze({}) }),
  Object.freeze({ id: 'dark', colorScheme: 'dark' as const, tokens: Object.freeze({}) }),
])

const BUILTIN_INSPECT_TOKENS: readonly ThemeTokenInspection[] = Object.freeze([
  { name: '--qilin-alias-bg-base', description: 'Application base background.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-alias-bg-base' },
  { name: '--qilin-alias-bg-layer-1', description: 'Primary raised surface background.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-alias-bg-layer-1' },
  { name: '--qilin-alias-bg-layer-2', description: 'Secondary nested surface background.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-alias-bg-layer-2' },
  { name: '--qilin-alias-bg-overlay', description: 'Overlay and popover background.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-alias-bg-overlay' },
  { name: '--qilin-alias-border-l1', description: 'Primary subtle border.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-alias-border-l1' },
  { name: '--qilin-alias-border-l2', description: 'Secondary stronger border.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-alias-border-l2' },
  { name: '--qilin-alias-brand-primary', description: 'Primary brand accent.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-alias-brand-primary' },
  { name: '--qilin-alias-label-primary', description: 'Primary text color.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-alias-label-primary' },
  { name: '--qilin-alias-label-secondary', description: 'Secondary text color.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-alias-label-secondary' },
  { name: '--qilin-alias-state-error-primary', description: 'Primary error state color.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-alias-state-error-primary' },
  { name: '--qilin-alias-state-idle-primary', description: 'Primary inactive state color.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-alias-state-idle-primary' },
  { name: '--qilin-alias-state-success-primary', description: 'Primary success state color.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-alias-state-success-primary' },
  { name: '--qilin-alias-state-warn-primary', description: 'Primary warning state color.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-alias-state-warn-primary' },
  { name: '--qilin-specific-sidebar-fill', description: 'Sidebar column and title-row background.', valueType: 'CSS color', requiresLightAndDark: true, cssVariable: '--qilin-specific-sidebar-fill' },
])

/**
 * Theme registry and preference owner. `light`/`dark` are built in (the base
 * stylesheets carry both palettes); third-party themes register alias-layer
 * overrides. Color skins form a second axis: {@link registerSkin} publishes
 * selectable token overlays that compose over whichever scheme the user picks.
 * Reads go through {@link getTheme}; scheme writes only through
 * {@link setTheme}, skin writes only through {@link setSkin}; continuous sync
 * only through the `theme/change` event. {@link overrideTokens} stacks partial
 * token layers over the active theme and the selected skin without touching
 * the registries.
 * The service holds the `prefers-color-scheme` media query (environment
 * sensing, not presentation) and re-emits when the OS scheme flips while the
 * preference is `system`.
 */
export class ThemeRuntime {
  private readonly ctx: ClientContext
  private readonly host: ConfigForm<ThemeSettings>
  private themes: ThemeDefinition[] = [...BUILTIN_THEMES]
  private skins: ThemeSkin[] = []
  private skin: string = DEFAULT_SKIN
  private preference: ThemePreference
  private fontSizes: FontSizes = bootstrapFontSizes()
  private fontFamilies: FontFamilies = bootstrapFontFamilies()
  private density: Density = bootstrapDensity()
  private revision = 0
  /** Own settings writes not yet settled; adoption waits for zero so a Host echo of an earlier write cannot revert a later local change. */
  private pendingWrites = 0
  private snapshot: ThemeSnapshot
  private readonly media: MediaQueryList | undefined
  private readonly listeners = new Set<() => void>()
  /** Theme snapshots as a bare observable source; the renderer binds it as the `useTheme` standard prop. */
  readonly source: HostObservable<ThemeSnapshot> = {
    getSnapshot: (): ThemeSnapshot => this.snapshot,
    subscribe: (listener: () => void): (() => void) => {
      this.listeners.add(listener)
      return () => { this.listeners.delete(listener) }
    },
  }
  /** Override layers by source; seq (monotonic) is the stacking order. */
  private readonly overrides = new Map<string, { seq: number; tokens: ThemeTokenOverrides }>()
  private overrideSeq = 0

  /**
   * @param ctx - owning context (change events are emitted on it; the
   * media-query and scope listeners are released through ctx.effect on dispose).
   * @param host - durable preference scope owned by the same plugin.
   */
  constructor(ctx: ClientContext, host: ConfigForm<ThemeSettings>) {
    this.ctx = ctx
    this.host = host
    this.preference = DEFAULT_PREFERENCE
    // Non-browser runs (node e2e booting the client tree) have no matchMedia.
    this.media = typeof matchMedia === 'undefined' ? undefined : matchMedia('(prefers-color-scheme: dark)')
    this.snapshot = this.buildSnapshot()
    if (this.media !== undefined) {
      const media = this.media
      const onChange = (): void => {
        if (this.preference !== 'system') return
        this.publish()
      }
      ctx.effect(() => {
        media.addEventListener('change', onChange)
        return () => { media.removeEventListener('change', onChange) }
      }, 'ui-theme: prefers-color-scheme listener')
    }
    ctx.effect(() => host.subscribe(() => { this.adopt() }), 'ui-theme: settings scope adoption')
    this.adopt()
    installFontSizeShortcuts(ctx, SETTINGS_NS, (delta) => { this.adjustFontSizes(delta) })
  }

  /**
   * Read the current immutable theme snapshot.
   * @returns the current snapshot (stable reference until the next change).
   */
  getTheme(): ThemeSnapshot {
    return this.snapshot
  }

  /**
   * Export the current token directory without reading DOM or computed styles.
   * @returns stable JSON-safe token descriptions, including registered and override-only names.
   */
  exportInspectTokens(): ThemeTokenInspection[] {
    const tokens = new Map(BUILTIN_INSPECT_TOKENS.map(token => [token.name, token]))
    for (const theme of this.themes) {
      for (const name of Object.keys(theme.tokens)) {
        if (!tokens.has(name)) tokens.set(name, dynamicToken(name))
      }
    }
    for (const skin of this.skins) {
      for (const name of Object.keys(skin.tokens)) {
        if (!tokens.has(name)) tokens.set(name, dynamicToken(name))
      }
    }
    for (const layer of this.overrides.values()) {
      for (const name of Object.keys(layer.tokens)) {
        if (!tokens.has(name)) tokens.set(name, dynamicToken(name))
      }
    }
    return [...tokens.values()].map(token => ({ ...token })).sort((left, right) => left.name.localeCompare(right.name))
  }

  /**
   * Switch the theme preference — the only scheme write entry.
   * Built-in preferences are written through the settings scope and every
   * accepted value emits `theme/change`.
   * @param id - a registered theme id or `system`; unknown ids throw.
   */
  setTheme(id: string): void {
    if (id !== 'system' && !this.themes.some(t => t.id === id)) {
      throw new Error(`theme "${id}" is not registered`)
    }
    if (this.preference === id) return
    this.preference = id as ThemePreference
    if (isThemePreference(id)) this.write(() => this.host.set(THEME_PREFERENCE_FIELD, id))
    this.publish()
  }

  /**
   * Switch the color skin — the only skin write entry. The selection is
   * persisted through the settings scope; the overlay resolves at snapshot
   * build time, so an id whose provider is not registered falls back to the
   * platform palette while the durable selection stays for a later load.
   * @param id - a registered skin id or the empty id; unknown ids throw.
   */
  setSkin(id: string): void {
    if (id !== DEFAULT_SKIN && !this.skins.some(skin => skin.id === id)) {
      throw new Error(`skin "${id}" is not registered`)
    }
    if (this.skin === id) return
    this.skin = id
    this.write(() => this.host.set(SKIN_FIELD, id))
    this.publish()
  }

  /**
   * Switch the surface density — the only density write entry. The value is
   * persisted through the settings scope and emits `theme/change`.
   * @param next - accepted density level; an unknown value throws.
   */
  setDensity(next: Density): void {
    if (!isDensity(next)) throw new Error(`density "${String(next)}" is not a registered level`)
    if (this.density === next) return
    this.density = next
    this.write(() => this.host.set(DENSITY_FIELD, next))
    this.publish()
  }

  /**
   * Change one role's font size — the only font-size write entry. Accepted
   * values are written through the settings scope and emit `theme/change`.
   * @param role - font role.
   * @param px - integer px within the role's `FONT_SIZE_SPECS` range; out-of-range or fractional values throw.
   */
  setFontSize(role: FontRole, px: number): void {
    const spec = FONT_SIZE_SPECS[role]
    if (!isFontSize(role, px)) throw new Error(`${role} font size ${px} is outside ${spec.min}..${spec.max}`)
    if (this.fontSizes[role] === px) return
    this.fontSizes = Object.freeze({ ...this.fontSizes, [role]: px })
    this.write(() => this.host.set(spec.field, px))
    this.publish()
  }

  /**
   * Step all font sizes within their own ranges and save changed fields in one mutation.
   * Emits one `theme/change`; no write or event occurs when every role is at its limit.
   * @param delta - one pixel to add or remove from each role's current size.
   */
  private adjustFontSizes(delta: 1 | -1): void {
    const fontSizes = { ...this.fontSizes }
    const fields: Record<string, number> = {}
    for (const role of FONT_ROLES) {
      const { field, min, max } = FONT_SIZE_SPECS[role]
      const px = Math.max(min, Math.min(max, fontSizes[role] + delta))
      if (px === fontSizes[role]) continue
      fontSizes[role] = px
      fields[field] = px
    }
    const ops = Object.entries(fields).map(([field, value]) => ({ op: 'set' as const, path: [field], value }))
    if (ops.length === 0) return
    this.fontSizes = Object.freeze(fontSizes)
    this.write(() => this.host.mutate(ops))
    this.publish()
  }

  /**
   * Change one role's font list — the only font-family write entry. The value
   * is normalized, written through the settings scope, and emits `theme/change`
   * when the normalized list differs.
   * @param role - font role.
   * @param value - comma-separated family names; a value without names restores the built-in stack.
   */
  setFontFamily(role: FontRole, value: string): void {
    const list = normalizeFontFamily(value)
    if (this.fontFamilies[role] === list) return
    this.fontFamilies = Object.freeze({ ...this.fontFamilies, [role]: list })
    this.write(() => this.host.set(FONT_FAMILY_FIELDS[role], list))
    this.publish()
  }

  /** Queue one settings write, then adopt the durable section once no own write remains. */
  private write(operation: () => Promise<boolean>): void {
    this.pendingWrites += 1
    void operation().finally(() => {
      this.pendingWrites -= 1
      this.adopt()
    })
  }

  /** Adopt the scope's accepted durable preference without writing it back. */
  private adopt(): void {
    if (this.pendingWrites > 0) return
    const section = this.host.getSnapshot().value
    if (section === undefined) return
    const fontFamilies = durableFontFamilies(section)
    const fontSizes = sectionFontSizes(section)
    const density = isDensity(section.density) ? section.density : DEFAULT_DENSITY
    if (this.preference === section.preference && this.skin === section.skin && this.density === density
      && FONT_ROLES.every(role => this.fontSizes[role] === fontSizes[role] && this.fontFamilies[role] === fontFamilies[role])) return
    this.preference = section.preference
    this.skin = section.skin
    this.fontSizes = fontSizes
    this.fontFamilies = fontFamilies
    this.density = density
    this.publish()
  }

  /**
   * Register a theme. Duplicate id throws (single occupant per id; the
   * built-in pair counts; `system` is a preference, not a registrable id).
   * @param definition - theme id, colorScheme, and alias-token overrides.
   * @returns disposer. Disposing the theme backing the active preference
   * resets the preference to the default so the UI never keeps tokens of an
   * unregistered theme.
   */
  register(definition: ThemeDefinition): () => void {
    if (definition.id === 'system') throw new Error('"system" is a preference, not a registrable theme id')
    if (this.themes.some(t => t.id === definition.id)) {
      throw new Error(`theme "${definition.id}" is already registered`)
    }
    const tokens: ThemeTokens = {}
    for (const [name, value] of Object.entries(definition.tokens)) tokens[canonicalTokenName(name)] = value
    const entry: ThemeDefinition = Object.freeze({ ...definition, tokens: Object.freeze(tokens) })
    this.themes = [...this.themes, entry]
    this.publish()
    return () => {
      if (!this.themes.some(t => t.id === definition.id)) return
      this.themes = this.themes.filter(t => t.id !== definition.id)
      if (this.preference === definition.id) {
        this.preference = DEFAULT_PREFERENCE
      }
      this.publish()
    }
  }

  /**
   * Register a color skin. Duplicate ids throw; the empty id is the platform
   * palette selector, not a registrable skin. The overlay folds under every
   * `overrideTokens` layer, so a deployment layer still wins. Disposal removes
   * the registration and republishes; the durable selection is untouched, so a
   * later registration restores the user's pick.
   * @param skin - skin id, display name, and alias-token overrides.
   * @returns disposer removing exactly this registration (idempotent).
   */
  registerSkin(skin: ThemeSkin): () => void {
    if (skin.id === DEFAULT_SKIN) throw new Error('the empty skin id selects the platform palette and is not registrable')
    if (this.skins.some(registered => registered.id === skin.id)) {
      throw new Error(`skin "${skin.id}" is already registered`)
    }
    const entry: ThemeSkin = Object.freeze({
      id: skin.id, label: skin.label, tokens: validateOverrides(skin.id, skin.tokens),
    })
    this.skins = [...this.skins, entry]
    this.publish()
    return () => {
      if (!this.skins.some(registered => registered.id === entry.id)) return
      this.skins = this.skins.filter(registered => registered.id !== entry.id)
      this.publish()
    }
  }

  /**
   * Stack a token override layer on top of the active theme — the token-level
   * analogue of slot shading: the base theme stays untouched, layers compose
   * in seq order with later layers winning per-token, and removing a layer
   * restores whatever it covered. Calling again with the same source replaces
   * that source's whole layer and restacks it on top (effect re-registration
   * semantics). Emits `theme/change` with the recomposed snapshot.
   * @param source - layer identity; one layer per source (dynamic packages
   * pass their package id — the façade pins it, so it also names the layer's
   * origin for inspection).
   * @param tokens - token-name → `{ light, dark }` value pairs. Validated at
   * runtime (model-authored callers reach this boundary with untyped JS);
   * a bare string value throws a teaching error.
   * @returns disposer removing exactly the layer this call created; a no-op
   * once the source has re-overridden (the newer layer is not torn down).
   */
  overrideTokens(source: string, tokens: ThemeTokenOverrides): () => void {
    const layer = { seq: this.overrideSeq++, tokens: validateOverrides(source, tokens) }
    this.overrides.set(source, layer)
    this.publish()
    return () => {
      if (this.overrides.get(source) !== layer) return
      this.overrides.delete(source)
      this.publish()
    }
  }

  private buildSnapshot(): ThemeSnapshot {
    const resolvedId = this.preference === 'system'
      ? (this.media?.matches === true ? 'dark' : 'light')
      : this.preference
    // Both built-ins always exist; a registered preference id resolves or has
    // been reset by its disposer, so the lookup cannot miss.
    const active = this.themes.find(t => t.id === resolvedId)
    /* v8 ignore next 2 -- needs a registry without light/dark, which register()/dispose() cannot produce */
    if (active === undefined) throw new Error(`theme registry lost "${resolvedId}"`)
    // An unregistered selection (its provider is not loaded) falls back to the
    // platform palette while the durable id stays for a later registration.
    const skin = this.skins.find(entry => entry.id === this.skin)
    return Object.freeze({
      preference: this.preference,
      skin: this.skin,
      skins: Object.freeze([...this.skins]),
      fontSizes: this.fontSizes,
      fontFamilies: this.fontFamilies,
      density: this.density,
      active: this.composeActive(active, skin),
      themes: Object.freeze([...this.themes]),
      revision: this.revision,
    })
  }

  /**
   * Fold the selected skin and the override layers into the active definition:
   * the skin first, then layers in seq order, later wins per-token, each value
   * picked for the active color scheme (the presenter consumes the composed
   * snapshot and needs no override awareness). Without a skin or layers the
   * registered definition passes through by identity.
   */
  private composeActive(active: ThemeDefinition, skin: ThemeSkin | undefined): ThemeDefinition {
    if (skin === undefined && this.overrides.size === 0) return active
    const tokens: ThemeTokens = { ...active.tokens }
    if (skin !== undefined) {
      for (const [name, modes] of Object.entries(skin.tokens)) tokens[name] = modes[active.colorScheme]
    }
    for (const layer of [...this.overrides.values()].sort((a, b) => a.seq - b.seq)) {
      for (const [name, modes] of Object.entries(layer.tokens)) {
        tokens[name] = modes[active.colorScheme]
      }
    }
    return Object.freeze({ ...active, tokens: Object.freeze(tokens) })
  }

  private publish(): void {
    this.revision += 1
    this.snapshot = this.buildSnapshot()
    for (const listener of [...this.listeners]) listener()
    this.ctx.emit('theme/change', this.snapshot)
  }
}

/**
 * Read the font sizes the Host boot script wrote on `body` before any plugin
 * ran, so the initial snapshot matches first paint and ui-layout's presenter
 * does not flash the schema defaults while the settings read is in flight.
 * Non-browser runs, mounts without the boot script, and out-of-range values
 * fall back to each role's default; the durable settings adoption still lands afterwards.
 */
function bootstrapFontSizes(): FontSizes {
  /* v8 ignore next -- needs a documentless run (node e2e booting the client tree), not constructible under jsdom */
  if (typeof document === 'undefined') return DEFAULT_FONT_SIZES
  const read = (role: FontRole): number => {
    const parsed = Number.parseInt(document.body.style.getPropertyValue(FONT_SIZE_SPECS[role].variable), 10)
    return isFontSize(role, parsed) ? parsed : FONT_SIZE_SPECS[role].default
  }
  return Object.freeze({ text: read('text'), code: read('code'), terminal: read('terminal') })
}

/** Font lists the Host boot script wrote on `body`, read for the same first-paint reason as {@link bootstrapFontSizes}. */
function bootstrapFontFamilies(): FontFamilies {
  /* v8 ignore next -- needs a documentless run (node e2e booting the client tree), not constructible under jsdom */
  if (typeof document === 'undefined') return Object.freeze({ text: '', code: '', terminal: '' })
  const style = document.body.style
  return Object.freeze({
    text: normalizeFontFamily(style.getPropertyValue(fontFamilyVariable('text'))),
    code: normalizeFontFamily(style.getPropertyValue(fontFamilyVariable('code'))),
    terminal: normalizeFontFamily(style.getPropertyValue(fontFamilyVariable('terminal'))),
  })
}

/** Normalized font lists from one accepted settings section (hand-edited documents may hold raw input). */
function durableFontFamilies(section: ThemeSettings): FontFamilies {
  return Object.freeze({
    text: normalizeFontFamily(section.textFontFamily),
    code: normalizeFontFamily(section.codeFontFamily),
    terminal: normalizeFontFamily(section.terminalFontFamily),
  })
}

/** Density the Host boot script wrote on `body`, read for the same first-paint reason as {@link bootstrapFontSizes}. */
function bootstrapDensity(): Density {
  /* v8 ignore next -- needs a documentless run (node e2e booting the client tree), not constructible under jsdom */
  if (typeof document === 'undefined') return DEFAULT_DENSITY
  const value = document.body.dataset.qilinDensity
  return isDensity(value) ? value : DEFAULT_DENSITY
}

/**
 * Canonical CSS custom property for one theme token name. Dsh-era `--dsw-*`
 * names from installed plugin themes and skins map onto the `--qilin-*` tokens
 * components read, including the two running-label spellings that changed stem.
 * @param name - token name supplied by a theme, skin, or override layer.
 * @returns the canonical `--qilin-*` spelling, or the name unchanged when it is not a dsh alias.
 */
function canonicalTokenName(name: string): string {
  if (!name.startsWith('--dsw-')) return name
  if (name === '--dsw-alias-label-deep-diving') return '--qilin-alias-label-running'
  if (name === '--dsw-alias-label-deep-diving-shimmer') return '--qilin-alias-label-running-shimmer'
  return `--qilin-${name.slice('--dsw-'.length)}`
}

/**
 * Runtime shape check for one override layer (model-authored callers pass
 * untyped JS through the dynamic-package façade, so the static type cannot
 * enforce the pair shape there). Returns a defensive per-token copy keyed by
 * canonical token name so later caller mutation cannot reach the stored layer.
 */function validateOverrides(source: string, tokens: ThemeTokenOverrides): ThemeTokenOverrides {
  const validated: ThemeTokenOverrides = {}
  for (const [name, value] of Object.entries<unknown>(tokens)) {
    if (typeof value === 'string') {
      throw new TypeError(
        `theme override "${name}" from "${source}" is a bare string — pass { light: ${JSON.stringify(value)}, dark: ${JSON.stringify(value)} } `
        + '(repeat the value when it is the same in both palettes); a single value goes illegible when the user switches color scheme',
      )
    }
    if (typeof value !== 'object' || value === null
      || typeof (value as { light?: unknown }).light !== 'string'
      || typeof (value as { dark?: unknown }).dark !== 'string') {
      throw new TypeError(
        `theme override "${name}" from "${source}" must map to a { light, dark } pair of strings — one value per color scheme`,
      )
    }
    const modes = value as ThemeTokenModes
    validated[canonicalTokenName(name)] = { light: modes.light, dark: modes.dark }
  }
  return validated
}

function dynamicToken(name: string): ThemeTokenInspection {
  return {
    name,
    description: 'Theme token registered by the current Client composition.',
    valueType: 'CSS value',
    requiresLightAndDark: true,
    ...(name.startsWith('--') ? { cssVariable: name } : {}),
  }
}

/**
 * Required services: settings transport plus slots/locale for the Appearance
 * row. `remote` carries the forwarded settings invalidation that
 * `ctx.configForms.get(entryId)` subscribes to on this context.
 */
export const inject = ['slots', 'locale', 'remote', 'configForms']

/**
 * Client plugin body: provide the theme service and register the
 * feature-owned Appearance and font settings rows into the General section's item
 * slot (a feature owns its settings surface).
 * @param ctx - client cordis context.
 */
export function apply(ctx: ClientContext): void {
  installThemeStyles(ctx)
  const host = ctx.configForms.get<ThemeSettings>(THEME_SETTINGS_NAMESPACE)
  const theme = new ThemeRuntime(ctx, host)
  ctx.provide('theme', theme)
  ctx.slots.provideRoot({ hooks: { theme: theme.source } })

  ctx.effect(() => ctx.locale.register(SETTINGS_NS, { zh, en }), 'ui-theme: settings row dictionaries')

  const store = createAppearanceRowStore()
  let bound: BoundActions<typeof store> | undefined
  const fontStore = createFontRowStore()
  let fontBound: BoundActions<typeof fontStore> | undefined
  const skinOptions = (snapshot: ThemeSnapshot): readonly AppearanceSkinOption[] => snapshot.skins.map(
    skin => ({ id: skin.id, label: ctx.locale.resolveText(skin.label) }),
  )
  const sync = (snapshot: ThemeSnapshot): void => {
    bound?.sync(snapshot.preference, snapshot.skin, snapshot.density, snapshot.revision)
    bound?.syncSkins(skinOptions(snapshot))
    fontBound?.sync(snapshot.fontSizes, snapshot.fontFamilies, snapshot.revision)
  }
  ctx.on('theme/change', sync)
  // Skin labels are provider-owned localized text, so a language switch re-resolves
  // them without a theme change.
  ctx.effect(() => ctx.locale.subscribe(() => { sync(theme.getTheme()) }), 'ui-theme: skin label language')
  const injected = (actions: BoundActions<typeof store>): AppearanceRowInjected => {
    bound = actions
    // Re-sync from the getter so no event is lost between registration and
    // first render (the store's revision guard drops stale duplicates).
    sync(theme.getTheme())
    return {
      setTheme: (id) => { theme.setTheme(id) },
      setSkin: (id) => { theme.setSkin(id) },
      setDensity: (level) => { theme.setDensity(level) },
    }
  }
  ctx.slots.inject('settings.general.item', () => ctx.slots.register({
    name: 'settings.general.item',
    id: 'appearance',
    order: 10,
    store,
    locale: SETTINGS_NS,
    inject: injected,
  }, AppearanceRow))

  ctx.slots.inject('settings.general.item', () => ctx.slots.register({
    name: 'settings.general.item',
    id: 'font-size',
    order: 11,
    store: fontStore,
    locale: SETTINGS_NS,
    inject: (actions: BoundActions<typeof fontStore>): FontSettingsInjected => {
      fontBound = actions
      sync(theme.getTheme())
      return {
        setFontFamily: (role, value) => { theme.setFontFamily(role, value) },
        setFontSize: (role, px) => { theme.setFontSize(role, px) },
      }
    },
  }, FontSettingsGroup))
}
