/** Package admission shared by offline catalog generation and release ordering. */

/**
 * Public QiLin releases that the Web and Desktop Plugins page lists for
 * on-demand installation. The admission list lives in
 * `@qilin-agent/official-bundles` beside the installation's other bundle lists,
 * so the Plugins page and the offline catalog read one source.
 */
export { CONNECTOR_BUNDLES, ON_DEMAND_BUNDLES, RENAMED_BUNDLES, RETIRED_BUNDLES, SUPERSEDED_BUNDLES } from '@qilin-agent/official-bundles'
