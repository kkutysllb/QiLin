/**
 * Settings slot contract — the canonical home of every settings slot type,
 * owned by the settings domain base rather than by the shell that renders
 * them (ui-settings-general, which occupies `sidebar.settings`). The shell has
 * zero copy of its own: ALL text (panel title, header actions, close aria,
 * section content) arrives from registrants. A feature owns its own settings
 * pages — adding a setting never means editing the shell; copy that belongs to
 * no single feature (chrome, the General section) is owned by ui-settings-general too.
 */

import type {} from '@qilin-agent/client-ui-slots'

/**
 * The settings panel's open channel, provided as `ctx.settingsShell` so a
 * surface outside the shell (a sidebar row, the account menu) can reveal the
 * panel and select a section. The panel state stays with the shell occupant;
 * this service only carries the request and is inert until that occupant
 * mounts.
 */
export interface SettingsShell {
  /**
   * Reveal the settings panel, optionally selecting one section.
   * @param sectionId - section to select; omitted keeps the current selection.
   */
  open(sectionId?: string): void
}

declare module '@qilin-agent/kylin' {
  interface Context {
    /** The settings panel's reveal channel; inert until the shell occupant mounts. */
    settingsShell: SettingsShell
  }
}

declare module '@qilin-agent/client-ui-slots' {
  interface SlotFactoryMap {
    /**
     * One `settings.section` entry, rendered wherever a surface shows that page: the Settings panel and the Plugins
     * page. Props: `id` (the entry's id) and `close` (the surface's leave action, passed to the entry). Registered by
     * the settings shell, which therefore declares `settings.section`.
     */
    'settings.section.view': {
      scope: 'root'
      props: SettingsSectionViewProps
      children: { 'settings.section': { kind: 'list'; scope: 'root' } }
    }
  }

  interface SlotMap {
    /**
     * The panel title text seat. Content renders inside the nav heading row;
     * the dialog's accessible name points at that node via aria-labelledby.
     * Absent contribution leaves the heading empty.
     */
    'settings.header': { kind: 'single'; scope: 'root'; owner: SettingsHeaderOwnerProps }
    /**
     * One settings page per list entry. Registrant options carry the nav
     * identity: `id` (section key, drives `only` filtering), `order` (nav
     * position), `label` (registrant-localized display text — the registrant
     * re-registers with fresh text on locale change, so the shell never
     * subscribes locale state; the ledger bump doubles as the shell's
     * re-render trigger). Sections render inside the panel content column.
     * (`settings.general.item`, declared by ui-settings-general's General
     * entry, is typed in the locale package — the common dependency of every
     * item registrant; the shell neither declares nor renders it.)
     */
    'settings.section': { kind: 'list'; scope: 'root'; owner: SettingsSectionOwnerProps }
    /**
     * Optional navigation icons addressed by the matching settings.section id.
     * The registration id must equal the target section's id; unmatched ids
     * never render. The icon's label option is not displayed.
     * The shell owns the button and label and keeps its default glyph when
     * no icon is registered for that id.
     */
    'settings.section.icon': { kind: 'list'; scope: 'root'; inline: true; owner: SettingsSectionIconOwnerProps }
    /**
     * Root-scoped onboarding steps contributed by settings features. The
     * shell mounts one ordered step at a time; the active registrant either
     * completes itself or keeps ownership until the user completes its sole
     * path. Registrants own readiness, copy, dialog behavior, AND visible
     * chrome: a step wraps its visible content in its modal surface (including
     * `#root` inert ownership) and renders null while private facts are still
     * loading. The shell paints no chrome of its own, so a mounted-but-deciding
     * step shows and blocks nothing.
     */
    'settings.onboarding': { kind: 'list'; scope: 'root'; owner: SettingsOnboardingOwnerProps }
    /**
     * One preference row inside the General section — the additive seat for a
     * single setting that needs no page of its own (a whole page is
     * `settings.section`), contributed by the feature plugin that owns the
     * preference (locale → Language, ui-theme → Appearance, ui-conversation →
     * Composer Enter). Options: `id` (row key), `order` (row position). The
     * section column only stacks rows, so a row draws its own internals,
     * including its label: nothing projects a `label` here and the owner passes
     * no props at all — copy, current value, and the write path are all yours,
     * through your own inject face and `host.call`. Declared at runtime by
     * ui-settings-general's General entry; the type lives here with every other
     * settings slot type, because this package is the settings domain's base
     * layer and every registrant already depends on it for `ctx.configForms`.
     */
    'settings.general.item': { kind: 'list'; scope: 'root'; owner: SettingsGeneralItemOwnerProps }
    /** Mark rendered by the shell-owned About page. */
    'settings.about.mark': { kind: 'single'; scope: 'root'; owner: SettingsMarkOwnerProps }
  }
}
/** Owner share of a settings project mark. */
export interface SettingsMarkOwnerProps {
  /** Requested square edge in pixels. */
  size: number
  /** Optional class name supplied by the host surface. */
  className?: string | undefined
}

/** Owner share of a General preference row (the section supplies nothing). */
export interface SettingsGeneralItemOwnerProps {
  /** Marker field: item owner props are intentionally empty. */
  children?: never
}

/** Owner share of the header title seat (the shell supplies nothing). */
export interface SettingsHeaderOwnerProps {
  /** Marker field: header owner props are intentionally empty. */
  children?: never
}

/**
 * Owner share of a settings section entry. The shell owns modal visibility
 * and navigation; a section's data arrives through its own inject faces and
 * stores. `close` is the one shell affordance a section receives, for flows
 * that leave settings altogether (starting a session from a section) — the
 * onboarding coordinator's `openSection`/`complete` precedent, inverted.
 */
export interface SettingsSectionOwnerProps {
  /** Close the settings panel (the shell owns the open state). */
  close: () => void
}

/** Caller props of the `settings.section.view` Factory. */
export interface SettingsSectionViewProps {
  /** The `settings.section` entry id to render. */
  id: string
  /** The rendering surface's leave action. */
  close: () => void
}

/** Icon presentation supplied by the settings navigation row. */
export interface SettingsSectionIconOwnerProps {
  /** Requested square edge in pixels. */
  size: number
  /** Whether this section is selected. */
  active: boolean
}

/** Owner share of the currently active settings-backed onboarding step. */
export interface SettingsOnboardingOwnerProps {
  /** Stable id of the step currently selected by the coordinator. */
  stepId: string
  /** Complete or skip this step and transfer ownership to the next entry. */
  complete: () => void
  /** Open the settings panel directly on one registered section. */
  openSection: (id: string) => void
}
