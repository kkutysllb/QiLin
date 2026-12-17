/**
 * Installation-owned bundle lists shared by the Host and the Plugins page.
 * @module @qilin-agent/official-bundles
 */

export {
  CONNECTOR_BUNDLES, EXPERIMENTAL_BUNDLES, EXTENSION_BUNDLES, HIDDEN_BUNDLES, MORE_BUNDLES, ON_DEMAND_BUNDLES,
  RENAMED_BUNDLES, RETIRED_BUNDLES, SUPERSEDED_BUNDLES, SWITCHED_LAYERS,
} from './bundles.ts'
export { isExperimentalBundle, isHiddenBundle, isOnDemandBundle, isSwitchedLayer } from './placement.ts'
