/**
 * The dark-gold color pack: the "玄金" landing VI extended to both schemes.
 *
 * The dark values transplant the landing page's tokens verbatim
 * (apps/web/src/landing/landing.css); the light values derive the matching
 * warm-paper variant because the landing VI ships no light mode. Accent
 * contrast is WCAG AA verified: the deep link gold #7d6126 clears 5.3:1 on
 * paper #f8f5ee where the VI's gold-700 #8f6f2e reaches only 4.3:1, and
 * white on gold-700 (light primary buttons) holds 4.7:1.
 *
 * Omitted on purpose: state colors (error/success/warn/info), the ongoing
 * blue state-business family (kept distinct from warn amber), masks, and
 * tokens with no current component consumer. Hover follows each platform's
 * convention: dark schemes brighten (landing CTA gold-500 -> gold-300),
 * light schemes darken (gold-700 -> #7d6126).
 */

import type { ThemeTokenOverrides } from '@qilin-agent/client-ui-theme/client'
import type { SkinPack } from '../skin.ts'

/** Dark-gold tokens over the platform palettes. Every value states both schemes. */
export const QILIN_TOKENS: ThemeTokenOverrides = Object.freeze({
  /* Brand gold: dark carries the landing gold-500 accent (8.2:1 on the dark
     canvas), light deepens to gold-700 so white on-primary text and focus
     rings clear AA on paper. Primary-button hover mirrors the landing CTA
     (brighten to gold-300) on dark and the platform's darken convention on
     light. */
  '--qilin-alias-brand-primary': { light: '#8f6f2e', dark: '#c9a24a' },
  '--qilin-alias-button-primary-hover': { light: '#7d6126', dark: '#f3dc9e' },
  '--qilin-alias-link': { light: '#7d6126', dark: '#f3dc9e' },

  /* Surfaces: dark is the landing stack verbatim (bg/surface/raised plus one
     derived step for layer-3), light keeps the platform's light design of
     near-white layers over a warm-paper canvas. The sidebar joins the canvas
     family in both schemes, as the landing header sits on its background. */
  '--qilin-alias-bg-base': { light: '#f8f5ee', dark: '#0d0b09' },
  '--qilin-alias-bg-layer-1': { light: '#fdfbf5', dark: '#16130f' },
  '--qilin-alias-bg-layer-2': { light: '#fdfbf5', dark: '#1d1915' },
  '--qilin-alias-bg-layer-3': { light: '#fdfbf5', dark: '#26211c' },
  /* Module and card fills reuse this pack's recessed selector and hover-solid
     steps so cards, tabs, tags, and form fields follow the selected pack. */
  '--qilin-alias-bg-layer-4': { light: '#f0ebdf', dark: '#26211c' },
  '--qilin-alias-bg-module-platform': { light: '#f4f0e6', dark: '#26211c' },
  '--qilin-alias-bg-multi-select': { light: '#f4f0e6', dark: '#26211c' },
  '--qilin-alias-card-fill': { light: '#fdfbf5', dark: '#1d1915' },
  '--qilin-alias-card-fill-hover': { light: '#f4f0e6', dark: '#26211c' },
  '--qilin-alias-bg-overlay': { light: '#e9e3d6', dark: '#4f4939' },
  '--qilin-alias-bg-skeleton': { light: 'rgba(64, 52, 30, 0.06)', dark: 'rgba(239, 233, 223, 0.08)' },
  '--qilin-specific-sidebar-fill': { light: '#f1ece0', dark: '#0d0b09' },
  '--qilin-specific-sidebar-nav-item-hover': { light: '#ede7d9', dark: '#1a1611' },
  '--qilin-specific-sidebar-nav-item-active': { light: '#e8e1d0', dark: '#221d16' },
  '--qilin-specific-sidebar-nav-item-active-accent': { light: '#8f6f2e', dark: '#c9a24a' },

  /* Component surfaces: user bubbles, the composer input, selectors, tips,
     and the dark floating toasts/tooltips, all re-hued warm. */
  '--qilin-specific-bubble': { light: '#f3edde', dark: '#221d17' },
  '--qilin-specific-input-major': { light: '#fffdf8', dark: '#211c16' },
  '--qilin-specific-selector': { light: '#f4f0e6', dark: '#26211c' },
  '--qilin-specific-tip': { light: '#f4f0e6', dark: '#26211c' },
  '--qilin-alias-toast-bg': { light: '#2c261d', dark: '#2b251d' },
  '--qilin-alias-tooltip-bg': { light: '#241f17', dark: '#2b251d' },

  /* Ink: dark is the landing ink ramp (hi/mid/low), light is its warm
     near-black counterpart over paper; tertiary and caption keep the base
     palettes' relative dimming steps. */
  '--qilin-alias-label-primary': { light: '#221d15', dark: '#efe9df' },
  '--qilin-alias-label-primary-dimmed': { light: '#332c21', dark: '#ded6c8' },
  '--qilin-alias-label-secondary': { light: '#5f5749', dark: '#a89f90' },
  '--qilin-alias-label-tertiary': { light: '#857c6c', dark: '#8a8172' },
  '--qilin-alias-label-caption': { light: '#988e7c', dark: '#75705f' },
  '--qilin-alias-label-dimmed': { light: '#d3ccbc', dark: '#4f4a3f' },
  '--qilin-alias-label-primary-inverted': { light: '#fdfbf5', dark: '#221d15' },

  /* Hairlines and hovers: the base palettes' black/white alpha washes
     re-based on warm ink (#efe9df dark, #3c301a light) at the same steps. */
  '--qilin-alias-border-l1': { light: 'rgba(60, 48, 26, 0.07)', dark: 'rgba(239, 233, 223, 0.07)' },
  '--qilin-alias-border-l2': { light: 'rgba(60, 48, 26, 0.11)', dark: 'rgba(239, 233, 223, 0.12)' },
  '--qilin-alias-border-l2-darkmode-thin': { light: 'rgba(60, 48, 26, 0.11)', dark: 'rgba(239, 233, 223, 0.07)' },
  '--qilin-alias-border-l3': { light: 'rgba(60, 48, 26, 0.13)', dark: 'rgba(239, 233, 223, 0.16)' },
  '--qilin-alias-border-l4': { light: 'rgba(60, 48, 26, 0.17)', dark: 'rgba(239, 233, 223, 0.20)' },
  '--qilin-alias-border-inverted': { light: 'rgba(60, 48, 26, 0)', dark: 'rgba(239, 233, 223, 0.06)' },
  '--qilin-alias-border-inverted2': { light: 'rgba(60, 48, 26, 0)', dark: 'rgba(239, 233, 223, 0.08)' },
  '--qilin-alias-interactive-bg-hover': { light: 'rgba(101, 82, 40, 0.08)', dark: 'rgba(239, 233, 223, 0.08)' },
  '--qilin-alias-interactive-bg-active': { light: 'rgba(101, 82, 40, 0.13)', dark: 'rgba(239, 233, 223, 0.14)' },
  '--qilin-alias-interactive-bg-hover-accent': { light: 'rgba(101, 82, 40, 0.14)', dark: 'rgba(239, 233, 223, 0.24)' },
  '--qilin-alias-interactive-bg-hover-solid': { light: '#f0ebdf', dark: '#26211c' },

  /* Secondary button family: the neutral fills the platform paints in each
     mode, re-hued to the warm neutrals at the same depth steps. */
  '--qilin-alias-button-contrast-fill': { light: '#5f5749', dark: '#efe9df' },
  '--qilin-alias-button-elevated-fill': { light: '#fffdf8', dark: '#2b251c' },
  '--qilin-alias-button-floating-fill': { light: '#fffdf8', dark: '#211c16' },
  '--qilin-alias-button-floating-hover': { light: '#f0ebdf', dark: '#26211c' },
  '--qilin-alias-button-ghost-active-fill': { light: '#f0ebdf', dark: '#2b251c' },
  '--qilin-alias-button-ghost-active-hover': { light: '#e9e3d4', dark: '#332c22' },
  '--qilin-alias-button-ghost-active-border': { light: '#9a9080', dark: '#77705f' },
  '--qilin-alias-button-tool-bar-fill': { light: 'rgba(96, 88, 70, 0.5)', dark: 'rgba(140, 128, 100, 0.4)' },
  '--qilin-alias-button-tool-bar-hover': { light: 'rgba(96, 88, 70, 0.6)', dark: 'rgba(140, 128, 100, 0.5)' },
  '--qilin-alias-button-tool-bar-fill-invisible': { light: 'rgba(60, 48, 26, 0.36)', dark: 'rgba(45, 40, 31, 0.36)' },

  /* Code surfaces and scrollbars: the neutral reading surfaces move to warm
     parchment (light) and the landing's deep warm stack (dark). */
  '--qilin-alias-markdown-code-block': { light: '#f4efe3', dark: '#191511' },
  '--qilin-alias-markdown-code-block-banner': { light: '#efe9da', dark: '#211c16' },
  '--qilin-alias-markdown-inline-code': { light: '#f3eee0', dark: '#221d17' },
  '--qilin-alias-markdown-citation': { light: '#efe9db', dark: '#221d17' },
  '--qilin-alias-markdown-tag': { light: '#f1ecdf', dark: '#211c16' },
  '--qilin-alias-scrollbar-bg-l1': { light: '#e3dccb', dark: '#4a4336' },
  '--qilin-alias-scrollbar-bg-l2': { light: '#e3dccb', dark: '#57503f' },
  '--qilin-alias-scrollbar-hover-l1': { light: '#d5ccb6', dark: '#57503f' },
  '--qilin-alias-scrollbar-hover-l2': { light: '#d5ccb6', dark: '#665f4c' },

  /* Seal: carries the cinnabar of the product seal for surfaces that must
     match the stamp. Its two values are the seal body gradient's own stops
     (ui-primitives QilinSeal.tsx): the mid stop on light surfaces and the lit
     upper stop on dark ones, so the label clears 4.5:1 against both the light
     sidebar #f1ece0 and the dark #0d0b09. Changing the seal gradient means
     changing this token with it. */
  '--qilin-specific-brand-seal-fill': { light: '#b7352c', dark: '#c94a40' },
})

/** The dark-gold pack as one selectable skin. */
export const QILIN_PACK: SkinPack = Object.freeze({
  id: 'qilin',
  label: Object.freeze({ zh: '玄金', en: 'Xuanjin' }),
  boot: Object.freeze({ light: '#f8f5ee', dark: '#0d0b09' }),
  tokens: QILIN_TOKENS,
})
