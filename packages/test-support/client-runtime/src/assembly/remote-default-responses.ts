/**
 * Default responses for every Remote endpoint the web assembly calls while
 * booting and rendering with no sessions, no workspaces, and default settings.
 * The comment above each row names the plugin that calls it; endpoints boot
 * never touches stay absent so a new call fails loud. `$events` is built into
 * `RemoteMock`.
 * @module @qilin-agent/client-test-runtime/src/assembly/remote-default-responses
 */
import { ok, openStream, type RemoteTable } from '@qilin-agent/remote-mock'

/** Default responses of the boot-time Remote endpoints; a spec loads it first and layers its own table on top. */
export const remoteDefaultResponses: RemoteTable = {
  unary: {
    // api-session-controller `sessions.handleConnected()` on `connection/reset`.
    'session/list': ok({ items: [] }),
    // ui-settings `mirror.ensure()` at apply and again on `connection/reset`.
    'settings/describe': ok({ writable: true, hasDocument: false, namespaces: [] }),
    // ui-plugin-manager manager store `read()` at apply and on `connection/reset`;
    // no `managementAvailable` means the assembly Host exposes no profile management.
    'pluginInventory/list': ok({ entries: [] }),
    // ui-model-selection `ModelDirectoryResolver` constructor.
    'session/modelCatalog': ok({
      default: { provider: 'deepseek-official', model: 'deepseek-flash' },
      routableProviders: [],
      groups: [],
      failures: [],
    }),
    // ui-agent-preset hero chip and header label on first mount.
    'agentPresets/list': ok({ presets: [], authorable: false }),
    // cordis-client-runner `ClientCordisInspectRegistry.sync` at apply and on `connection/reset`.
    'dynamicCordisRunner/syncInspectManifest': ok(null),
    // ui-cordis inventory at apply and on `connection/reset`.
    'dynamicCordisRunner/inventory': ok([]),
    // ui-settings-web-search card `readCredential()` when the settings mirror first publishes.
    'credentials/describe': ok({}),
    // ui-settings-web-search controller `readProviders()` at apply and on provider invalidations.
    'web/listProviders': ok({ search: [], fetch: [] }),
    // ui-permission-presets `PermissionCatalogDirectory` on its first read for a connection generation.
    'permissionPresets/catalog': ok({ options: [] }),
    // ui-schedule catalog source `list()` at mount and on `schedule/changed`.
    'schedule/catalog': ok([]),
    // ui-schedule Session-catalog source `list()` for the open Session.
    'schedule/list': ok([]),
    // ui-settings-models `ModelDirectoryStore` joins the declared providers with the configurable ones.
    'llm/listProviders': ok([]),
    'llm/listConfigurableProviders': ok([]),
  },
  // Stream endpoints the roster opens later than boot; declared so a spec that forgets the script gets a stream miss.
  streams: [
    // api-session-controller `SessionEventStream.follow` when a Session opens.
    'session/follow',
  ],
  stream: {
    // api-session-controller client `apply`: the control stream's opening baseline, then open.
    'session/control': openStream([{ type: 'baseline', value: { jobs: {}, projections: {} } }]),
    // api-workspace-controller client `apply`: the follow stream's opening baseline, then open.
    'workspace/follow': openStream([{
      type: 'baseline',
      value: {
        items: [], environments: [], archivedSessionIds: [], pinnedSessionIds: [],
        deletingSessionIds: [], capabilities: { sessionDelete: true },
      },
    }]),
    // ui-agent-opens `apply` watches the viewed Session; open requests are a
    // transient push with no replay, so the open-empty stream is the default.
    'sidebarOpens/watch': openStream([]),
    // api-remote-access client `mountAccess`: the owner's access snapshot, then open.
    'remoteAccess/follow': openStream([{ type: 'baseline', owner: true }]),
    // client-ui-session-status `installReading`: open with no records until a spec scripts one.
    'sessionStatus/follow': openStream([{ type: 'baseline', items: [] }]),
    // ui-connector-account `apply`: the registered connector accounts, none in a default composition, then open.
    'connectorAccounts/watch': openStream([{ accounts: [] }]),
  },
}
