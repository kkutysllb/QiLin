/** Locale bundles for the built-in plugins settings section and the plugin configuration pages. */

/** Locale keys these surfaces render. */
export type PluginsSettingsLocaleKey =
  | 'nav' | 'title' | 'intro' | 'tabs' | 'empty'
  | 'overridden' | 'reset' | 'readOnly' | 'unavailable'
  | 'save' | 'saving' | 'saveFailed' | 'invalidNumber'
  | 'bashTitle' | 'bashDescription' | 'bashTimeoutMs' | 'bashTimeoutMsHint'
  | 'bashMaxOutputBytes' | 'bashMaxOutputBytesHint'
  | 'agentLoopTitle' | 'agentLoopDescription' | 'agentLoopMaxParallel' | 'agentLoopMaxParallelHint'
  | 'webSearchTitle' | 'webSearchDescription'
  | 'webSearchUseApi' | 'webSearchUseApiHint' | 'webSearchAutoHint' | 'webSearchGuide' | 'webSearchGuideUrl'
  | 'webSearchApiKey' | 'webSearchApiKeyHint' | 'webSearchApiKeySet' | 'webSearchApiKeyUnset'
  | 'webSearchBaseUrl' | 'webSearchBaseUrlHint' | 'webSearchMaxUses' | 'webSearchMaxUsesHint'
  | 'webSearchSearchApiBaseUrl' | 'webSearchSearchApiBaseUrlHint' | 'webSearchCount' | 'webSearchCountHint'
  | 'webSearchInvalidCount'
  | 'gitTitle' | 'gitDescription'
  | 'gitBin' | 'gitBinHint' | 'ghBin' | 'ghBinHint'
  | 'gitTimeoutMs' | 'gitTimeoutMsHint' | 'gitDiscoveryTimeoutMs' | 'gitDiscoveryTimeoutMsHint'
  | 'ghTimeoutMs' | 'ghTimeoutMsHint'
  | 'gitMaxDiffBytes' | 'gitMaxDiffBytesHint' | 'gitMaxStderrChars' | 'gitMaxStderrCharsHint'
  | 'gitMaxListEntries' | 'gitMaxListEntriesHint'
  | 'subagentTitle' | 'subagentDescription' | 'subagentLimitsTitle'
  | 'subagentMaxDepth'
  | 'subagentDepthHelpLabel' | 'subagentDepthHelp'
  | 'subagentDepthZero' | 'subagentDepthOne' | 'subagentDepthOverride'
  | 'subagentMaxActive'
  | 'subagentCapacityHelpLabel' | 'subagentCapacityHelp'
  | 'subagentDepthInvalid'
  | 'subagentCapacityInvalid'
  | 'subagentModelSelectionTitle'
  | 'subagentModelSelectionToggle' | 'subagentModelSelectionChoose' | 'subagentModelSelectionAllowed'
  | 'subagentModelSelectionLoading' | 'subagentModelSelectionLoadFailed' | 'subagentModelSelectionRetry'
  | 'subagentModelSelectionPartial' | 'subagentModelSelectionUnavailable'
  | 'subagentModelSelectionUnavailableGroup' | 'subagentModelSelectionEmpty'
  | 'subagentModelSelectionRequired' | 'subagentModelSelectionConflict' | 'subagentModelSelectionOff'
  | 'subagentModelSelectionDefaultLabel' | 'subagentModelSelectionDefaultNone'
  | 'subagentModelSelectionDefaultHint'

/** English copy. */
export const en: Record<PluginsSettingsLocaleKey, string> = {
  nav: 'Built-in plugins',
  title: 'Built-in plugins',
  intro: 'Inspect the plugins this deployment ships.',
  tabs: 'Plugin views',
  empty: 'This deployment exposes no plugin views.',
  overridden: 'Overridden',
  reset: 'Reset to default',
  readOnly: 'This deployment stores settings read-only.',
  unavailable: 'This plugin is not loaded, so it cannot be configured right now.',
  save: 'Save',
  saving: 'Saving…',
  saveFailed: 'The deployment did not accept these values; they were left for you to correct.',
  invalidNumber: 'Enter a number, or leave blank to use the default.',
  bashTitle: 'Shell',
  bashDescription: 'Limits every command the agent runs.',
  bashTimeoutMs: 'Command timeout (ms)',
  bashTimeoutMsHint: 'How long one command may run before it is terminated.',
  bashMaxOutputBytes: 'Output cap per stream (bytes)',
  bashMaxOutputBytesHint: 'Output beyond this spills to a temporary file rather than being lost.',
  agentLoopTitle: 'Agent loop',
  agentLoopDescription: 'How the agent dispatches tool calls.',
  agentLoopMaxParallel: 'Parallel tool calls',
  agentLoopMaxParallelHint: 'Upper bound on parallel-safe calls running at once within one step.',
  gitTitle: 'Git repositories',
  gitDescription: 'Binaries and limits behind repository status, commits, and pull requests.',
  gitBin: 'Git executable',
  gitBinHint: 'Path of the git binary every repository call spawns.',
  ghBin: 'gh executable',
  ghBinHint: 'Path of the gh binary every pull-request call spawns.',
  gitTimeoutMs: 'Command timeout (ms)',
  gitTimeoutMsHint: 'How long one diff or mutation command may run before it is killed.',
  gitDiscoveryTimeoutMs: 'Discovery timeout (ms)',
  gitDiscoveryTimeoutMsHint: 'How long repository discovery may run; failing workspaces read as not a repository.',
  ghTimeoutMs: 'gh timeout (ms)',
  ghTimeoutMsHint: 'How long one GitHub API call may run; gh is slower than local git.',
  gitMaxDiffBytes: 'Diff cap (bytes)',
  gitMaxDiffBytesHint: 'A larger diff fails with too-large instead of being shortened.',
  gitMaxStderrChars: 'Error detail cap (chars)',
  gitMaxStderrCharsHint: 'How many stderr characters one failure answer carries.',
  gitMaxListEntries: 'List cap (entries)',
  gitMaxListEntriesHint: 'Upper bound on branches or pull requests one list answer returns.',
  webSearchTitle: 'Web search',
  webSearchDescription: 'Set up the DeepSeek search provider.',
  webSearchUseApi: 'Use DeepSeek Search API for every search',
  webSearchUseApiHint: 'Every web search uses the DeepSeek Search API, billed per search. See the ',
  webSearchAutoHint: "Follows the conversation's model: DeepSeek models use DeepSeek server-side search, which has no per-search charge; other models use DeepSeek Search API. Details: ",
  webSearchGuide: 'Search & Fetch guide',
  webSearchGuideUrl: 'https://api-docs.deepseek.com/guides/search',
  webSearchApiKey: 'API key',
  webSearchApiKeyHint: 'Stored outside the settings file. Leave blank to keep the current key.',
  webSearchApiKeySet: 'A key is configured.',
  webSearchApiKeyUnset: 'No key is configured; search is unavailable until one is.',
  webSearchBaseUrl: 'Messages API base URL',
  webSearchBaseUrlHint: 'Include the API prefix, such as https://api.deepseek.com/anthropic/v1. The provider appends /messages. Leave blank to restore the default.',
  webSearchMaxUses: 'Max searches per request',
  webSearchMaxUsesHint: 'How many searches the auxiliary model may run within one Messages request. Applies only to the Messages API.',
  webSearchSearchApiBaseUrl: 'Search / Fetch API base URL',
  webSearchSearchApiBaseUrlHint: 'Include the API prefix, such as https://api.deepseek.com/v1/tools. The provider appends /search or /fetch. Leave blank to restore the default.',
  webSearchCount: 'Results per search',
  webSearchCountHint: 'Results returned per query: an integer from 1 to 50, default 10. This controls result count, not search calls. web_search keeps no more sources than its own result limit.',
  webSearchInvalidCount: 'Enter an integer from 1 to 50, or leave blank to use the default.',
  subagentTitle: 'Subagent',
  subagentDescription: 'Set Subagent recursion depth, count, and models.',
  subagentLimitsTitle: 'Limits',
  subagentMaxDepth: 'Maximum recursion depth',
  subagentDepthHelpLabel: 'About maximum recursion depth',
  subagentDepthHelp: 'Limits how many levels of Subagents an Agent can create.',
  subagentDepthZero: 'Disable Subagents',
  subagentDepthOne: 'Only the main Agent can create Subagents',
  subagentDepthOverride: 'If a tool defines its own maximum recursion depth, that setting takes precedence.',
  subagentMaxActive: 'Subagent parallelism limit',
  subagentCapacityHelpLabel: 'About the Subagent parallelism limit',
  subagentCapacityHelp: 'Total live Subagents under the same main Agent, across all recursion levels. The main Agent is excluded. New start requests are rejected when the limit is reached.',
  subagentDepthInvalid: 'Enter a whole number of 0 or more.',
  subagentCapacityInvalid: 'Enter a whole number of 1 or more.',
  subagentModelSelectionTitle: 'Model selection',
  subagentModelSelectionToggle: 'Allow agents to choose models for Subagents',
  subagentModelSelectionChoose: 'When enabled, agents can choose a provider, model, and reasoning effort for each Subagent from the authorized models below. Changes apply immediately to every session.',
  subagentModelSelectionAllowed: 'Models agents may choose',
  subagentModelSelectionLoading: 'Loading models…',
  subagentModelSelectionLoadFailed: 'Models could not be loaded.',
  subagentModelSelectionRetry: 'Retry',
  subagentModelSelectionPartial: 'Some model providers could not be loaded; saved choices remain removable.',
  subagentModelSelectionUnavailable: 'Currently unavailable',
  subagentModelSelectionUnavailableGroup: 'Saved but currently unavailable',
  subagentModelSelectionEmpty: 'No model provider currently advertises a model.',
  subagentModelSelectionRequired: 'Select at least one model before saving.',
  subagentModelSelectionConflict: 'Settings changed elsewhere. Discard your draft and try again.',
  subagentModelSelectionOff: 'Subagents use configured defaults or inherit the parent agent\'s model. Saved model choices are retained.',
  subagentModelSelectionDefaultLabel: 'Default Subagent model',
  subagentModelSelectionDefaultNone: 'No default — inherit the provider or deployment default',
  subagentModelSelectionDefaultHint: 'Every delegation that names no model starts on this route. Only the authorized models above are offered.',
}

/** Simplified Chinese copy. */
export const zh: Record<PluginsSettingsLocaleKey, string> = {
  nav: '内置插件',
  title: '内置插件',
  intro: '查看内置部署的插件列表',
  tabs: '插件视图',
  empty: '本部署没有开放任何插件视图。',
  overridden: '已覆盖',
  reset: '恢复默认',
  readOnly: '本部署的设置为只读。',
  unavailable: '该插件当前未加载，暂时无法配置。',
  save: '保存',
  saving: '保存中…',
  saveFailed: '本部署没有接受这些值，已保留供你修改。',
  invalidNumber: '请填数字；留空表示使用默认值。',
  bashTitle: '终端',
  bashDescription: '限制 agent 运行的每一条命令。',
  bashTimeoutMs: '命令超时（毫秒）',
  bashTimeoutMsHint: '单条命令允许运行多久，超时即终止。',
  bashMaxOutputBytes: '单流输出上限（字节）',
  bashMaxOutputBytesHint: '超出部分会转存到临时文件，而不是被丢弃。',
  agentLoopTitle: 'Agent 循环',
  agentLoopDescription: 'Agent 如何派发工具调用。',
  agentLoopMaxParallel: '并行工具调用数',
  agentLoopMaxParallelHint: '同一步内最多同时运行多少个可并行的调用。',
  gitTitle: 'Git 仓库',
  gitDescription: '仓库状态、提交与拉取请求背后的二进制与限额。',
  gitBin: 'Git 可执行文件',
  gitBinHint: '每次仓库调用启动的 git 二进制路径。',
  ghBin: 'gh 可执行文件',
  ghBinHint: '每次拉取请求调用启动的 gh 二进制路径。',
  gitTimeoutMs: '命令超时（毫秒）',
  gitTimeoutMsHint: '单条差异或变更命令允许运行多久，超时即被终止。',
  gitDiscoveryTimeoutMs: '发现超时（毫秒）',
  gitDiscoveryTimeoutMsHint: '仓库发现允许运行多久；失败的工作区按「不是仓库」应答。',
  ghTimeoutMs: 'gh 超时（毫秒）',
  ghTimeoutMsHint: '单次 GitHub API 调用允许运行多久；gh 比本地 git 慢。',
  gitMaxDiffBytes: '差异上限（字节）',
  gitMaxDiffBytesHint: '超过上限的差异以 too-large 失败，而不是被截短。',
  gitMaxStderrChars: '错误详情上限（字符）',
  gitMaxStderrCharsHint: '一次失败应答携带多少 stderr 字符。',
  gitMaxListEntries: '列表上限（条）',
  gitMaxListEntriesHint: '一次列表应答最多返回多少分支或拉取请求。',
  webSearchTitle: '网页搜索',
  webSearchDescription: '设置 DeepSeek 的搜索提供方。',
  webSearchUseApi: '所有搜索都使用 DeepSeek Search API',
  webSearchUseApiHint: '每次网页搜索都走 DeepSeek Search API，按次计费。详见',
  webSearchAutoHint: '跟随当前会话的模型：DeepSeek 模型使用 DeepSeek 服务端搜索，搜索不按次收费；其他模型使用 DeepSeek Search API。详见',
  webSearchGuide: '网页搜索与抓取指南',
  webSearchGuideUrl: 'https://api-docs.deepseek.com/zh-cn/guides/search',
  webSearchApiKey: 'API Key',
  webSearchApiKeyHint: '不写入设置文件。留空表示保持当前密钥。',
  webSearchApiKeySet: '已配置密钥。',
  webSearchApiKeyUnset: '未配置密钥；配置之前搜索不可用。',
  webSearchBaseUrl: 'Messages API 基础地址',
  webSearchBaseUrlHint: '填写含 API 前缀的地址，例如 https://api.deepseek.com/anthropic/v1；程序追加 /messages，留空恢复默认。',
  webSearchMaxUses: '单次请求最多搜索次数',
  webSearchMaxUsesHint: '辅助模型在一次 Messages 请求内最多可执行的搜索次数，仅适用于 Messages API。',
  webSearchSearchApiBaseUrl: 'Search / Fetch API 基础地址',
  webSearchSearchApiBaseUrlHint: '填写含 API 前缀的地址，例如 https://api.deepseek.com/v1/tools；程序追加 /search 或 /fetch，留空恢复默认。',
  webSearchCount: '每次搜索结果数',
  webSearchCountHint: '每个查询返回的结果条数，须为 1–50 的整数，默认 10；不控制搜索调用次数。web_search 保留的来源数不超过其自身的结果上限。',
  webSearchInvalidCount: '请填 1–50 的整数；留空表示使用默认值。',
  subagentTitle: 'Subagent',
  subagentDescription: '设置 Subagent 的递归层级、数量和模型。',
  subagentLimitsTitle: '运行限制',
  subagentMaxDepth: '最大递归深度',
  subagentDepthHelpLabel: '最大递归深度说明',
  subagentDepthHelp: '限制 Agent 创建 Subagent 的递归层级。',
  subagentDepthZero: '禁用 Subagent',
  subagentDepthOne: '仅允许主 Agent 创建 Subagent',
  subagentDepthOverride: '如果某个工具单独设置了最大递归深度，以该工具的设置为准。',
  subagentMaxActive: 'Subagent 并行数量上限',
  subagentCapacityHelpLabel: 'Subagent 并行数量上限说明',
  subagentCapacityHelp: '同一主 Agent 下，所有递归层级同时存活的 Subagent 总数，主 Agent 不计入。达到上限时，新的启动请求会被拒绝。',
  subagentDepthInvalid: '请输入不小于 0 的整数。',
  subagentCapacityInvalid: '请输入不小于 1 的整数。',
  subagentModelSelectionTitle: '模型选择',
  subagentModelSelectionToggle: '允许 Agent 为 Subagent 选择模型',
  subagentModelSelectionChoose: '开启后，Agent 可以从下方授权模型中，为每个 Subagent 选择提供方、模型和推理强度。修改会立即对所有会话生效。',
  subagentModelSelectionAllowed: 'Agent 可选择的模型',
  subagentModelSelectionLoading: '正在加载模型…',
  subagentModelSelectionLoadFailed: '无法加载模型。',
  subagentModelSelectionRetry: '重试',
  subagentModelSelectionPartial: '部分模型提供方暂时无法加载；已保存的选择仍可移除。',
  subagentModelSelectionUnavailable: '当前不可用',
  subagentModelSelectionUnavailableGroup: '已保存但当前不可用',
  subagentModelSelectionEmpty: '当前没有模型提供方公布模型。',
  subagentModelSelectionRequired: '保存前请至少选择一个模型。',
  subagentModelSelectionConflict: '设置已在其他位置更新。请放弃修改后重试。',
  subagentModelSelectionOff: '关闭后，Subagent 使用配置的默认模型或继承父 Agent 的模型；已选模型会保留。',
  subagentModelSelectionDefaultLabel: '默认 Subagent 模型',
  subagentModelSelectionDefaultNone: '不设默认值，沿用提供方或部署的默认模型',
  subagentModelSelectionDefaultHint: '未指定模型的委派都从这条路由开始。候选仅为上方已授权的模型。',
}
