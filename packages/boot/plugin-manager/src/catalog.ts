/** Which bundles the Plugins page lists, derived from the shared bundle catalog. */
import { HIDDEN_BUNDLES, isExperimentalBundle, MORE_BUNDLES } from '@qilin-agent/official-bundles'
import type { BundleInfo } from './types.ts'

/**
 * Whether the Plugins page lists a bundle, so a person can open its details and switch it on or off there. The page and
 * every surface that sends a person to it use this one rule. An experimental optional bundle the More list holds back
 * keeps its card off the main list while the profile neither selects nor installs it.
 * @param bundle - The listing fields the rule reads. A bundle whose rows run without the profile selecting it, for
 * example through `cordis.patch.yml`, counts as `enabled`.
 * @returns Whether the bundle has an entry on the Plugins page. A hidden bundle never has one.
 */
export function listedInPlugins(
  bundle: Pick<BundleInfo, 'name' | 'official' | 'listedByDefault' | 'enabled' | 'installed' | 'error'>,
): boolean {
  if (HIDDEN_BUNDLES.has(bundle.name)) return false
  if (bundle.listedByDefault === false && !bundle.enabled && !bundle.installed) return false
  return bundle.official || bundle.installed || bundle.error !== undefined
}

/**
 * Whether the Plugins main list shows an official optional bundle: every bundle the catalog no longer marks
 * Experimental, plus the held-back More entries once the profile selects or installs them.
 * @param name - npm package name of the bundle.
 * @returns Whether the bundle belongs on the main list without selection.
 */
export function listedByDefault(name: string): boolean {
  return !isExperimentalBundle(name) || !MORE_BUNDLES.includes(name)
}
