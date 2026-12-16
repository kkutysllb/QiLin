# 实验性插件上游对齐（dsh 0.3.0-rc.2）与变更树功能对齐

日期：2026-12-16
范围：QiLin Web 实验性插件页中的语音输入、自动授权审查、变更请求与工作树、思考过程机器翻译、持久终端、会话搜索、随对话更新的标题、qilin 徽章技能、Ralph 循环。

## 对照口径

- 上游参照：`deepseek-harness` 0.3.0-rc.2 的 `packages/experimental` 对应包，逐包比对真实源码、测试、配置、语言文件与文档；纯包名 rescope 不计入功能差异。
- QiLin 既有命名、`@qilin-agent/*` 包名、中文/英文产品文案与 qiLin 品牌资产保留。上游新增但 QiLin 尚无对应基础设施的能力（账号栈、Split Session Store、`ToolContextUnavailableError`、`tool-retestkit` 等）不硬移植，记录在各项边界中。
- 变更请求与工作树的**前端 UI 保持 QiLin 现状**；后端能力按本地 `dsh-git-panel` 插件补齐，不移植其浮动面板 UI。

## 已落地

### 语音输入

- `speech-to-text` / `api-speech-to-text`：新增 `SpeechFailureCode` 与分类失败、`auto` 默认提供方及 `autoOrder` 选择、不可用准备状态、TTS 语言 fallback。
- `client-ui-voice-input`：新增 guidance/provider 选择、语言并集菜单、失败恢复/切换保护、性能清理及新 locale 字典；保留本地 SenseVoice 默认，未引入 QiLin 不存在的云端 `speech-to-text-deepseek`/账号登录。
- `speech-to-text-sensevoice`、`voice-input-bundle`：更新默认提供方配置（auto → sensevoice-local）和 worker 测试时序。

### 自动授权审查

- 审查输入改为固定 policy system prompt + 逐条历史消息、append-only schema 复用、user-instruction/direct-parent-instruction/fact 角色区分、`AutoReviewFailedError` 失败分类、关闭时保留 Auto 的卸载守卫；保留 QiLin 两语言及扩展语言 locale。

### 思考过程机器翻译

- `translator` 的 `ReasoningEffortId` 构造收紧；`client-ui-cot-translation` 新增六语言词典、React 回调稳定化与样式细节；bundle 更新图标、详情页与元数据；跳过 deepseek-account 登录栈。

### 会话搜索

- `tool-session-query` 保留 QiLin 现有投影/工具基建，新增八语言 locale 与包导出；bundle 新增详情页/预览/图标/多语言。上游依赖新 `agents.turnBoundaryOf()`、`retirement` 与 `session-data` 的改动未移植（QiLin 无对应包）。

### 标题、徽章、Ralph

- 标题与徽章：补充包级 locale、图标与文案更新；保留 `qilin-badge` 名称与资产，不切换为上游 DSH 品牌。
- `tool-ralph`：新增 `RalphError`/`RALPH_ERROR_CODES`、`ToolArgsError` 与取消 `AbortError` 分类，新增 locale，补测试；保留 QiLin workflow 配置。

### 持久终端

- `tool-terminal`：结构化 `ToolArgsError`/上下文错误/取消错误身份、后台参数错误、渲染与测试更新；`terminal-bundle` 保持 QiLin 现有组合（不引入上游终端面板 UI）。

### 工作树

- `worktree`：新增 `enter`/`exit`、`fetch` 阶段、投影版本升级、错误码与归档回收的未受限 Git 清理；冷 Session 读取改用 QiLin 的 `sessionProjectionCache.cachedSnapshot`。
- `tool-worktree`：`create_worktree` 变为 `enter_worktree` + `exit_worktree`，更新 locale、详情页、README 与真实 Loader 组合测试。
- 未移植上游 `sandbox-policy-git`（链接工作树授权）；QiLin 现有沙箱策略与 worktree 授权语义不同，已在 `worktree` README 说明。

### 变更请求与工作树（后端）

- `forge`：两级 polling（brief/snapshot）、自动合并/状态变化、查看器过滤/排序、rate-limited/tool-missing 失败分类、新默认轮询间隔。
- `forge-github`：新增 activity/commands/description/viewer、更新 provider/graphql/overview/threads/gh/index/mutation 等；规则注册由 provider 提供。
- `forge-session`：命令规则注册/编译、projection 规则参数化、PTC tool dispatch 折叠、引用查找与 watch 规则；适配 QiLin 的 `Session`/`shell.run`/`qilinEnv` 接口。
- 新增与 `dsh-git-panel` 1.1.1 后端功能对齐的 ForgePanel Remote：
  - `gitSnapshot`（状态计数、文件列表、分支、ahead/behind、远端/默认分支、worktree、计划文档扫描）
  - `gitBranches`、`gitCheckout`、`gitCreateBranch`、`gitDeleteBranch`
  - `gitCommit`、`gitPush`、`gitCompareUrl`
  - `gitGhList`、`gitGhCreatePr`、`gitGhMergePr`、`gitGhCreateIssue`（宿主 `gh` CLI、字面参数、清洗环境）
- 面板 UI 不替换为 `dsh-git-panel` UI；仅做兼容修复（fetch 阶段映射、失败码 locale）。

## 验证

- 变更包聚焦 vitest：
  - `forge` + `forge-github`：920/920
  - `forge-session`：150/150
  - `client-ui-forge`：1132/1132（含新增 `git-workspace.host.spec.ts` 11/11）
  - 语音/auto-review/terminal/worktree/tool-worktree：459/459
  - 翻译/搜索/标题/徽章/ralph：334/335（1 项为 translator 既有基线 `keeps the enabled shipped session-log extension out of paid native requests`）
- `tsc -b tsconfig.host.json` 通过；`pnpm run build` 通过。
- `test:docs`：21/21；`verify-type-equiv`、`verify-kylin-catalog`、`verify-tool-catalog`、`verify-config-catalog`、`verify-remote-assembly`、`verify-remote-method-names`、`verify-typert-face-dependencies`、`verify-client-ui-i18n`、`verify-package-dependencies`、`verify-runtime-closure`、`verify-source-artifacts`、`verify-cordis-config` 等通过。

## 边界与后续

- 语音输入未引入 QiLin 不存在的云端 ASR 提供方与账号登录 UX。
- 上游新增的 terminal-panel、forge-gitlab、sandbox-policy-git、tool-registry-native/ptc 等包未移植；它们不是截图中的 9 个实验性插件的必要依赖。
- 未移植项在对应 README 或包注释中保留说明；历史升级指南不重写。
