# 内置上下文面板（ui-context）实现计划

日期：2026-12-18。工作区：QiLin main（基线 `v3.1.13-rc.3`+1）。

## 1. 需求

- 在会话主窗口顶部 View 标签栏「轨迹图」之后新增「上下文」标签；属于 QiLin 内置插件，**默认开启**（随 web-app bundle 挂载，不需要用户在插件页安装）。
- 界面参考第三方 `dsh-context` 插件的 Context 标签页：上下文统计、Token 统计、耗时统计、当前上下文、上下文浏览器、上下文时间线。
- 不展示 dsh-context 截图红框中的插件信息 / 推广内容（插件详情卡、GitHub、SubRouter 推广等）。

## 2. 设计要点

- 新包 `@qilin-agent/client-ui-context`（`packages/client/ui-context`），浏览器侧只读插件：浏览器半边注册 `conversation.view`（id `context`，order 15，位于 chat 0 / trajectory 10 / agent-team 20 之间），节点半边为无操作 Loader 行。
- 数据全部来自已存在的只读面：`useTrajectory`（`TrajectorySnapshot`：requests、eventNodes、systemPrompts）与 `useProjection`（`contextPressure` / `contextBreakdown`）。不新增 Host 服务、不改 Session 事件格式、不做网络请求、不发送任何 prompt。
- 纯函数 `src/client/context-model.ts` 从快照计算：
  - 统计：轮次、步骤、技能加载、模型回复、注入/压缩事件、用户/读取/写入计数、工具调用与命令 Top 列表。
  - Token：按请求的 provider usage 计总（uncached input + cache read/write + output），cache 命中率；输入按系统提示词/工具定义/用户消息/注入内容/技能注入/工具调用/助手消息的固定密度估算份额归一到 provider 输入总量；输出拆为模型思考（`reasoningTokens` 或 reasoning 文本权重）、工具参数、模型回复。
  - 耗时：每个请求的等待（首 token 前）、生成（思考/工具参数/回复按输出权重拆分）、顶层工具执行；按轮次活跃跨度计算总活跃时长与其余开销。
  - 时间线：逐请求输入上下文总量、增量与分类组成。
  - 当前上下文与浏览器：最近一次请求的组成，按 `contextPressure` 锚定总量并显示窗口容量；七个展示分组（系统提示词、工具定义、用户消息、注入内容、技能注入、助手消息、工具结果）可展开查看逐项估算 token 与预览。
- 耗时与分类 token 为**估算/归因**，界面标注「≈」和说明，不宣称是 provider 计费明细。
- 仅依赖主题 token 的 CSS Modules，支持明暗主题与窄宽换行；所有界面文案进入 `locales.ts` 的 zh/en 字典。
- 在 `packages/bundle/web-app/cordis.patch.yml` 的 `ui-trajectory` 后插入 `ui-context` 行默认启用；同步 `packages/bundle/web-app/package.json`、`apps/cli/package.json`?（仅 web-app 即可，若解析需要再补）、`tsconfig.base.json`、`tsconfig.client.json`、`tsconfig.host.json` 排除项、`packages/test-support/client-runtime/package.json`。
- 生成物同步：`gen-client-catalog`（slot catalog）、必要时 `gen-config-catalog`/`gen-plugin-packages`。

## 3. 验证

- 单测：`context-model.client.spec.ts` 覆盖空快照、token 分类与 cache 汇总、时间估算、时间线/浏览器分组；`context-view.client.spec.tsx` 覆盖空状态、统计/图例、浏览器展开与时间线切换；插件注册测试覆盖 slot 身份/order/after-trajectory。
- 类型/构建：affected `tsc -b`、oxlint、`pnpm run build`。
- Web e2e：运行受影响会话界面测试，刷新因新增标签变化的 golden；新增或复用 seeded session 的上下文页截图/ARIA golden（如可行）。
- 门禁：`verify-client-packages`、`verify-client-catalog`、`verify-client-ui-i18n`、`verify-css-tokens`、`verify-package-meta`、`verify-package-readme-model-experience`、`verify-translation-pairing`、`verify-client-domain-graph` 等。
- 六维审计回写本文件。


## 4. 执行结果

- 新增内置插件包 `packages/client/ui-context`（`@qilin-agent/client-ui-context`）：节点半边为空 Loader 行，浏览器半边注册 `conversation.view`（id `context`、order `15`、locale `context`），位于 Chat（0）与 Trajectory（10）之后、Agent Team（20）之前。
- 界面按 dsh-context 上下文页面的核心版块实现：上下文统计（轮次/步骤/技能加载/模型回复、注入/压缩事件、输入输出、工具与命令分布）、Token 统计（圆环+缓存命中+分类归因）、耗时统计（圆环+分类图例+堆叠条+输出速度）、当前上下文（占用/容量/堆叠条/分类图例/模型标签）、上下文浏览器（前一步/当前/下一步、7 个可展开分组、逐项预览与估算 token、百分比）、上下文时间线（总览堆叠面积/单点堆叠柱、增量正负柱、悬停与点击联动浏览器）。不含插件信息、推广、费用估算或外部链接。
- 数据源全部只读：`useTrajectory` 的 `TrajectorySnapshot` 与 `useProjection('contextPressure')`；模型层为纯函数 `context-model.ts`，SVG 图表在 `ContextCharts.tsx`，文案在 `locales.ts` 的 zh/en 字典。
- 默认开启接线：`packages/bundle/web-app/cordis.patch.yml` 新增 `ui-context` 行；`packages/bundle/web-app/package.json`、`packages/test-support/client-runtime/package.json`、`tsconfig.base.json`、`tsconfig.client.json`、`tsconfig.host.json`、`apps/web/tsconfig.json`、`tsconfig.host.json` 的 host e2e 列表同步；`pnpm-lock.yaml` 更新。
- 生成物与文档：`pnpm run gen-client-catalog`（slot-catalog 增加 ContextView occupant）、`gen-module-graph`、`gen-config-catalog`、`gen-plugin-packages`；新增 `packages/client/ui-context/README.md` / `README.zh.md` / `README.i18n.yaml`，并在 `scripts/verify-package-readme-model-experience.ts` 登记 UI-only 的 none 说明。
- 测试：`packages/client/ui-context/tests` 5 个文件 / 39 个测试通过，`--coverage --coverage.include='packages/client/ui-context/src/**'` 全文件 100% 语句/分支/函数/行；新增 Web e2e `apps/web/tests/context-view.e2e.ts`（seed `snapshots/session/skill-load/session.v8.jsonl`，检查标签顺序、仪表盘、浏览器切换/展开、时间线模式与 golden `snapshots/web/context-view/ui.expected.md`）与 `snapshot.yml`。
- 受新标签影响的 Web golden 已刷新并 replay 通过：`snapshots/web/fresh-round-trip/ui.expected.md`、`ui-expanded.expected.md`、`snapshots/web/ptc-round/ui.expected.md`、`snapshots/web/skill-tool-row/ui.expected.md`、`snapshots/web/web-search-round/ui.expected.md`、`apps/web/tests/expected/cordis-history/ui.expected.md`；`apps/web/tests/replay-round-trip.e2e.ts`、`skill-tool-row.e2e.ts`、`ptc-round.e2e.ts`、`cordis-tool-round.e2e.ts`、`web-search-round.e2e.ts`、`context-view.e2e.ts` replay 全部通过（27 tests）。
- 类型/静态门禁：`tsc -b tsconfig.host.json`、`tsc -b tsconfig.client.json` 通过；`oxlint` 对 `packages/client/ui-context` 与 `apps/web/tests/context-view.e2e.ts` 0 错；`pnpm run build` 通过（463 client artifacts）。通过的门禁：`verify-client-catalog`、`verify-client-ui-i18n`、`verify-css-tokens`、`verify-package-meta`、`verify-client-route-resolution`、`verify-module-graph`、`verify-config-catalog`、`verify-plugin-packages`、`verify-dependency-catalog`、`verify-official-bundle-catalog`、`verify-package-readme-model-experience`、`verify-package-readme-limitations`、`verify-tool-catalog`、`verify-preset-copy`、translation pairing（ui-context README、module-graph、config-catalog）、`git diff --check`。
- 既有基线红项（均与 ui-context 无关，日志无 ui-context 命中）：`verify-client-packages` 的 `ui-session-status` runtime external 违规；`verify-package-dependencies` 的 `computer-use/cua` 未分类导出；`verify-client-domain-graph` 的既有 ui-sidebar-documentpreview/ui-tool/ui-workspace 违规；`verify-package-readme-summaries` 的 `web/tool-web` 123 词；`verify-kylin-catalog` 既有红项；`verify-env-catalog` 脚本不存在（未执行）。Web 既有失败：`subagent-conversation.e2e.ts`、`subagent-interrupt-ui.e2e.ts`（等待 `1 subagent` 按钮超时，与本次新增 View 无关）；另 `auto-review-denial`、`navigation-panes` 的既有 golden 漂移（Agent Teams 开关/右侧栏 Start 标签）未纳入本次改动，保持原 golden。

## 5. 六维审计

- 死代码：无新增死代码；未使用的 locale 键与图表/分组回退分支已删除；测试覆盖 100% 的包内源码，无 TODO/FIXME。
- 冗余代码：归因/计数/时间线仅在 `context-model.ts` 实现一次；圆环、堆叠条、时间线为共享展示组件；未引入 dsh-context 的 Host 投影/成本/推广逻辑。
- 安全漏洞：只读插件，无网络请求、无 Host 服务、无模型输入、无写入；输入仅来自已加载会话快照，文本预览做空白压缩与 180 字符截断；CSS 仅用语义/静态 token。
- 功能断点：空会话、无用量、仅输出用量、运行中请求、无配置模型、压缩请求、单点/多点时间线、正负增量、无窗口容量、超多工具/命令折叠为 Other 均有实现与测试。
- 接线遗漏：web-app 默认挂载行、web-app/package.json 依赖、client-runtime devDependency、tsconfig base/client/host、apps/web tsconfig exclude、host tsconfig include（e2e）、slot-catalog、module-graph、config-catalog、plugin-packages、README 双语配对、model-experience allowlist 均已更新。
- 业务逻辑断点：当前上下文锚定 pressure/projected 并归一化分类桶；无窗口时不伪造百分比；压缩请求没有 prompt 快照时仅按已加载事件估算且不虚构 system/tools 份额；时间线点击与浏览器联动、前一步/下一步/当前按钮状态一致。


## 6. 真实会话图表溢出修复（2026-12-18 复审）

### 根因

- 原时间线使用 SVG 堆叠面积图（`overflow: visible`），纵轴分母取 `request.inputTokens`，但堆叠高度使用 `composition.buckets` 的累计值；当某请求未上报 prompt 用量（如仅有输出 token 的请求）时，`composition.total` 回退为启发式 `rawInput`，两套总量不一致。真实长会话里该桶累计值远超 `maxInput`，坐标落到 viewBox 之外并被 `overflow: visible` 放大到整张卡片之外，造成截图中的巨型三角覆盖其他卡片。
- 对照 `dsh-context` 的 `timelineChart.tsx` / `timelineChart.css` / `timelineModel.ts`：它使用固定宽度（14px、gap 2px）的 HTML/CSS 横向滚动堆叠柱、112px 绘图区、左侧 5 档刻度、轮次标签带、增量正负堆叠，并对每个分段做高度限制；时间线总量与分类分段使用同一份 `RequestRecord.total`。

### 修复

- `context-model.ts`：时间线的点总量改用 `composition.total`（与堆叠桶同源），`delta` 与 `maxTotal` 同步按同一总量计算，消除两套分母。
- `ContextCharts.tsx`：重写 `TimelineChart` 为横向滚动的 HTML/CSS 堆叠柱时间线：
  - 固定 14px 柱宽 / 2px 间隔，112px 绘图区，5 条网格线与左侧刻度（总览：max/¾/½/¼/0；增量：+maxUp/+/0/-/-maxDown）。
  - 柱体与分类分段使用百分比高度并限制 ≤100%，彻底消除 SVG 坐标越界；超长会话横向滚动。
  - 每个柱是可聚焦的 `button`（aria-label、aria-pressed、title、hover/focus 高亮、选中描边），点击选中请求并联动上下文浏览器。
  - 按连续轮次渲染轮次标签带（宽度不足时显示 `#轮次`，title 保留完整“第 N 轮 · M 步”），增量模式正增量向上堆叠、负增量向下以降低透明度显示。
  - 新增溢出回归测试：构造桶值 500K+ 而 inputTokens=1 的请求，断言所有柱体高度 ≤100%。
- `ContextView.module.css`：移除旧 SVG 面积图/坐标/溢出样式，新增柱体、网格、轮次带与横向滚动样式；仅使用主题 token。
- 移除调试截图分支；刷新 `snapshots/web/context-view/ui.expected.md`，replay 通过。

### 验证（修复后）

- `packages/client/ui-context/tests`：40 测试通过，覆盖率 100%（语句/分支/函数/行）。
- `oxlint packages/client/ui-context apps/web/tests/context-view.e2e.ts`：0 错。
- `pnpm run build` 通过；`context-view.e2e.ts` replay 3/3 通过。
- README 双语更新并重录 pairing。
