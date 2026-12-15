/** Pure replay-safe render intents for runtime inspection. */
import type { GenericCallView } from '@qilin-agent/tools'

/**
 * Render one inspection call: the provider directory, or one provider query.
 * @param args - optional target platform, provider, and method.
 * @returns replay-safe generic call presentation.
 */
export function presentInspectCall(args: { query?: { platform: string; provider: string; method: string } }): GenericCallView {
  const query = args.query
  return query === undefined
    ? { card: 'generic', kind: 'read', title: 'List Kylin Inspect Providers' }
    : { card: 'generic', kind: 'read', title: `Query Kylin ${query.platform} ${query.provider}.${query.method}` }
}
