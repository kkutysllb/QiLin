# React 19 升级实施计划

- 日期：2026-12-27
- 状态：已执行并发布 3.1.16-rc.1（依赖升级、代码迁移、测试适配、本地门禁与发布见执行记录）
- 基线：main（已包含本计划；分析基线为 3.1.15-rc.5 发布后）
- 目标：React 19.3.x；以 React 19.3.1、react-dom 19.3.1、@types/react 19.3.4、@types/react-dom 19.3.0 作为实测基线
- 相关官方文档：
  - React 19 升级指南：https://react.dev/blog/2024/04/25/react-19-upgrade-guide
  - React 19 发布说明：https://react.dev/blog/2024/12/05/react-19
  - React 19.2：https://react.dev/blog/2025/10/01/react-19-2
  - React 19.3：https://react.dev/blog/2026/09/09/react-19-3
- 实验状态：已在隔离 worktree 完成 React 19.3.x 安装、类型检查与 GUI 测试；试验 worktree 已删除，main 工作树干净。

## 1. 结论

可行，建议作为独立预览版本推进，不需要重写渲染层。

QiLin 当前是 React 18.3.1 + 现代 JSX 转换 + createRoot/hydrateRoot + useSyncExternalStore，没有使用 ReactDOM.render、findDOMNode、propTypes/defaultProps、Legacy Context、string refs、react-test-renderer 等被移除的旧 API，也没有依赖 React 私有 internals。隔离试验里的实际成本集中在：

- 87 个 manifest 的版本提升与 lockfile；
- 62 个类型错误（29 个文件），绝大多数是 ref 可空性和 useRef 初始值；
- 4 个文件把 inert 的空字符串写法改成 boolean；
- 1 个生产文件（Tooltip）从 element.ref 迁移到 children.props.ref；
- 2 个生产文件改用 React.JSX.Element（全局 JSX 命名空间在 React 19 类型中已移除）；
- 10 个 GUI 测试失败的适配。

预计核心升级与回归约 3–5 人日，不含后续可选特性；主要风险是动态插件共享宿主 React 单例带来的第三方兼容性，以及 docs/vitepress 的 React 18 类型/依赖意外泄漏进客户端图。

## 2. 已确认的基线证据（新会话无需重做分析）

### 2.1 当前代码规模

- 87 个 workspace manifest 声明 React；59 个声明 react-dom；86 个声明 @types/react；44 个声明 @types/react-dom。
- 约 921 个 TSX 文件、612 个导入 React/ReactDOM 的非生成源码文件、481 个含 Hook 的文件、435 个使用 @testing-library/react 的测试文件。
- test:gui 基线：794 个测试文件、11984 项通过、1 项跳过。
- 现代基础设施已存在：jsx: react-jsx；createRoot/hydrateRoot；useSyncExternalStore；Suspense/lazy。
- 旧 API 扫描结果为 0：ReactDOM.render/hydrate/unmountComponentAtNode/findDOMNode、react-dom/test-utils、react-test-renderer、react-reconciler、propTypes/defaultProps、Legacy Context、string refs、SECRET_INTERNALS 使用均未发现。
- 仅存的旧式写法：
  - forwardRef：1 处（TurnNavigator）；不是阻塞项，可在升级后单独清理。
  - element.ref 读取：1 处（Tooltip.tsx:79）。
  - 无参数 useRef：6 个文件、11 处。
  - inert 字符串：4 个文件（AppFrame、TextShimmer、FontNotice、ImportServersDialog）。
  - 全局 JSX.Element：2 个生产文件（QuotePreview.tsx、command-chip-node.tsx）。
  - Context.Provider：约 20 处生产用法（含测试约 24 处）；React 19 仍支持，属于可选清理。

### 2.2 隔离试验实测

隔离 worktree 从 3.1.15-rc.5 发布后的 main 创建，修改 87 个 manifest 后执行 pnpm install --ignore-scripts，安装 React 19.3.1 / react-dom 19.3.1 / @types/react 19.3.4 / @types/react-dom 19.3.0 / use-sync-external-store 1.7.0，并生成 Typert 产物。结果：

- pnpm install：成功。
- tsc -b tsconfig.client.json：62 errors，29 files：
  - RefObject<T | null> 可空性：27；
  - useRef 必填初始值：11，另有 10 处 current 可能为 undefined 的连带赋值错误；
  - inert 字符串改 boolean：7；
  - 测试辅助类型与其他：3 处 UseGroupAction、2 处 SlotComponent 的 Promise<ReactNode> 兼容、2 处其他类型。
- 完整 test:gui：10 failed / 11968 passed / 7 skipped（781 个文件通过、9 个文件失败、4 个跳过；临时 worktree 的跳过数比 main 多，不作为功能结论）。
- 聚焦试验（ui-renderer、ui-primitives、ui-chat、ui-layout、ui-sidebar-documentpreview、ui-sidebar-terminal、ui-code-viewer、ui-agent-team、client-store、client-runtime）：298 个文件，8 failed / 4051 passed。
- 补充运行 packages/experimental 与 packages/computer-use 时，React UI 侧另发现 1 个 ImportServersDialog inert 测试失败；其余大量失败来自临时 worktree 环境/宿主测试，不作为 React 19 结论。

10 个 test:gui 失败的归因：

1. inert 行为（2 个测试）：AppFrame、TextShimmer 把 inert 写成空字符串，React 19 丢弃；真实产品行为问题，改 boolean 后恢复。
2. element.ref 警告（1 个测试）：Tooltip.tsx:79 读取 element.ref，React 19 输出警告（完整试验 12 次），导致 ui-session-status 的 console.error 断言失败；改读 children.props.ref。
3. 复制按钮 fake timers（3 个测试）：CodeBlock、SearchBlock、TerminalBlock 推进计时器后需用 act 包裹；已实测把 advanceTimersByTimeAsync 放入 act 后对应 CodeBlock 测试恢复，属于测试时序适配。
4. ref 回调参数精确断言（2 个测试）：CodeBlock、CodePreviewSwitch；React 19 DEV 的 runWithFiberInDEV 给 ref 回调多传 undefined 参数，测试应断言第一个参数而不是完整参数列表。
5. Legacy Context 第二参数（1 个测试）：ui-subagent SidebarChat 断言收到第二个 {}；React 19 移除 Legacy Context，函数组件不再有该参数；更新测试期望。
6. ModelsSection 草稿刷新（1 个测试）：React 19 下 renderSlot 记录到刷新过程中的旧快照调用；需要确认最终渲染并调整断言/刷新时机，默认视为测试适配项，若发现产品旧行残留则升级为产品修复。
7. client-runtime helpers 测试在聚焦运行中偶发一次时序失败，完整 test:gui 中通过；实施时需确保 act/flush 稳定，不要直接放宽断言。

补充发现：

- 试验环境里 @types/react@18 仍作为 docs/vitepress 的传递依赖存在，可能掩盖全局 JSX 命名空间问题；只用 React 19 类型做隔离检查时，JSX.Element 报 TS2503。因此 QuotePreview 与 command-chip-node 的两处 JSX.Element 必须迁移，并确认客户端类型图不再出现 @types/react@18。
- 以下第三方库在试验中可用：@testing-library/react 16.3.2（peer 声明支持 React 19）、@tanstack/react-virtual 3.14.9、@fortune-sheet/react 1.0.4（表格 UI 测试通过）、zustand 4.4.7 的 React-free 使用路径（client/store 测试通过）。
- @vitejs/plugin-react 4.7.0 兼容当前 Vite 6，使用 react-refresh ^0.17.0；试验未跑 dev server/HMR 和官方 build:official，实施阶段必须补验。
- 使用 use-sync-external-store 的直接依赖是 ui-renderer/package.json（1.2.0），需升级到 1.7.0；zustand 4.4.7 的嵌套 use-sync-external-store 1.2.0 在 trial lock 中仍解析出 React 18 peer，需升级 zustand 或加 pnpm override。
- 试验未验证：build:official、Vite dev/HMR、桌面打包与启动、Web e2e、录制快照、完整 test:docs/hygiene。这些是实施阶段的必过门禁。

## 3. 范围与默认决策

### 纳入本轮

- React、ReactDOM、@types/react、@types/react-dom 全仓统一升级。
- use-sync-external-store 升级；zustand 相关依赖清理。
- inert、element.ref、JSX.Element、useRef/RefObject 等必要代码与类型迁移。
- 所有现有测试的 React 19 适配，以及上述回归的新回归测试。
- 全量构建、测试、文档/卫生门禁、Web e2e、桌面端验证。
- 升级后的发布说明与计划状态记录（发版动作等待用户指令）。

### 不纳入本轮（另开试验）

- React Compiler、RSC/Server Components、活动视图架构改造。
- Activity 迁移现有隐藏视图/保留视图（独立价值高，但属于架构改动）。
- View Transitions、Trusted Types/CSP 策略启用、useEffectEvent 大规模重构。
- Vite 大版本升级、@vitejs/plugin-react 6.x 升级（与 React 19 无直接依赖；保持 Vite 6 + plugin-react 4.7.0，先验证 HMR）。
- 插件管理布局或其他产品功能修改。

### 默认决策

- React 版本：19.3.1（或实施时最新的 19.3.x，需更新计划记录具体版本）；peer 范围使用 ^19.0.0。
- 类型版本：@types/react ~19.3.4、@types/react-dom ~19.3.0（允许同 minor 的最新 19.3.x）。
- use-sync-external-store：直接依赖升级到 1.7.0。
- zustand：优先升级到 5.1.1 并验证 client/store 与运行时；若出现与 React 19 无关的 API 迁移阻力，则保留 4.4.7 并通过根 pnpm overrides 将 use-sync-external-store 统一到 1.7.0，记录原因。不得让客户端依赖图存在 React 18 运行时副本。
- docs/vitepress 可继续独立使用 React 18；必须确认它不进入客户端 tsconfig、构建输出或运行时模块图。
- 保留 ReactDOM 单例平台模型：不得同时向客户端暴露 React 18 与 React 19。
- 分支/worktree 建议：从 3.1.15-rc.5 发布后的 main 创建 feat/react-19-upgrade 分支或独立 worktree；不与业务功能、版本发布混合提交。
- 发版：本计划只执行升级与验证；版本 bump/tag/npm 发布在用户明确指令后按仓库发布纪律执行；预览版本需在发布说明中提示第三方插件兼容性变化。

### 实施时确认的记录（2026-12-27）

- 实际版本：react 19.3.1、react-dom 19.3.1、@types/react 19.3.4、@types/react-dom 19.3.0、use-sync-external-store 1.7.0；peer 范围 ^19.0.0。
- zustand 已升级到 ~5.1.1（client/store 与运行时验证通过），未使用 pnpm overrides。
- Vite 6.4.3、@vitejs/plugin-react 4.7.0、@testing-library/react 16.3.2 保持不升级。
- 共更新 88 个 manifest；lockfile 同步。pnpm why 显示 React 18 仅由 website/vitepress 的 @docsearch/react 引入，不在客户端类型或运行时模块图中。
- 用户指示 2026-12-27 一并发布 3.1.16-rc.1，并修复 3.1.15-rc.5 的两个反馈 bug（文件标签页空白、用户消息图片不显示，见 §8）。

## 4. 分阶段执行计划

### P0 准备与基线

- [x] 从 3.1.15-rc.5 发布后的 main 创建工作分支/worktree，确认工作树干净。（实际：在含本计划的 main 上创建 feat/react-19-upgrade 分支）
- [x] 复跑或确认基线：test:gui 794 文件 / 11984 项通过 / 1 项跳过；build:official 通过；test:docs 21/21；hygiene 25/25。（沿用计划记录；实施前工作树干净、依赖为 React 18.3.1）
- [x] 记录本机 Node/pnpm 版本与基线命令日志路径。（Node v24.24.0 / pnpm 12.16.1；本次日志 /tmp/react19-*.log）
- 停止点：基线明确，无业务改动混入。

### P1 依赖升级

- [x] 更新全部 React 相关 manifest：react/react-dom 升到 19.3.x；@types/react/@types/react-dom 升到 19.3.x；test-support/client-runtime 的 peer 范围改为 ^19.0.0。（实际 88 个 manifest：react/react-dom ^19.3.1、peer ^19.0.0、@types/react ~19.3.4、@types/react-dom ~19.3.0）
- [x] 更新 ui-renderer 的 use-sync-external-store 到 1.7.0，并同步本地 use-sync-external-store.d.ts（如类型不兼容则调整）。（原本地声明保留，类型检查通过）
- [x] 处理 zustand：优先升级 5.1.1；若保留 4.4.7，则加根 pnpm overrides 将 use-sync-external-store 统一为 1.7.0，并验证 client/store 相关测试。（已升级到 ~5.1.1，未使用 override）
- [x] 保持 apps/web 的 Vite 6.4.3、@vitejs/plugin-react 4.7.0、@testing-library/react 16.3.2 不升级（仓库根工具的 Vite 8 不在此轮升级范围）；记录 HMR 待验证。
- [x] pnpm install 更新锁文件；确认安装输出无新的 React 相关 peer 警告。（安装成功；仅有既存 peer/弃用警告）
- [x] 重新生成需要的 Typert 产物（按当前 build 流程），执行：
  - pnpm run gen-typert
  - pnpm exec tsc -b tsconfig.host.json
  - pnpm exec tsc -b tsconfig.client.json
  - pnpm why react -r；pnpm why @types/react -r；pnpm why use-sync-external-store -r
- [x] 断言客户端 workspace 与客户端依赖图解析到 React 19 / types 19；docs/vitepress 的 React 18 仅作为独立文档依赖存在，不得出现在客户端类型/运行时图中。（React 18 仅由 website/vitepress 的 @docsearch/react 引入）
- 验收：lockfile 与 manifest 一致；预计仍有约 62 个类型错误（本计划 §2.2），但不应出现新的 React 18 运行时解析；记录实际错误清单。

### P2 产品代码迁移

按先真实行为、后类型机械修复的顺序进行；不要批量运行 codemod 后不看 diff。

- [x] inert：改 boolean，移除空字符串 hack：
  - packages/client/ui-layout/src/client/AppFrame.tsx（CenterColumn、RightbarColumn、sidebarCol、bottomRow 等直接传 inert={boolean}）
  - packages/client/ui-primitives/src/TextShimmer.tsx（装饰层 inert={true} 或条件传入）
  - packages/client/ui-sidebar-documentpreview/src/client/office/FontNotice.tsx
  - packages/experimental/client-ui-connectors/src/client/ImportServersDialog.tsx
  - 同时更新相关注释（当前注释写着 React 18 需空字符串）。
- [x] Tooltip：packages/client/ui-primitives/src/Tooltip.tsx 的 children.ref 改为 children.props.ref（React 19 ref 作为普通 prop）；保留 cloneElement 合并 ref 的行为，必要时调整类型；确认不再输出 Accessing element.ref 警告。
- [x] JSX 命名空间：packages/client/ui-primitives/src/QuotePreview.tsx、packages/client/ui-conversation/src/client/input/editor/command-chip-node.tsx 改为 React.JSX.Element 或显式 import type { JSX } from 'react'；测试中未限定的 JSX.Element 同样处理。（两文件已显式 import type { JSX } from 'react'，无需再改）
- [x] useRef 无参数（6 文件、11 处）补初始值：
  - ui-primitives/src/image-drag.ts、JsonTree.tsx
  - ui-dockkit/src/components/TabLayout.tsx
  - ui-sidebar-terminal/src/client/terminal.tsx
  - ui-sidebar-documentpreview/src/client/pdf/pdf.tsx、zoom/ZoomViewport.tsx
  - 根据语义选择 useRef<T | null>(null) 或 useRef<T | undefined>(undefined)，并处理 current 赋值收窄。
- [x] RefObject 可空性（27 处）：调整辅助函数/组件的参数类型以接受 RefObject<T | null>，不要用 as any/unknown 绕过；重点热点：
  - ui-conversation/src/client/skeleton/InputBar.tsx、ConversationContent.tsx
  - ui-primitives/src/markdown/CodeBlock.tsx、ReadBlock.tsx
  - ui-chat/src/client/chat/ChatView.tsx、ChatGroupSeat.tsx、searchable-hidden.ts、use-chat-viewport.ts
  - ui-sidebar-right/src/client/shell/SidebarRight.tsx
  - ui-input-trigger/src/client/MenuView.tsx
  - ui-commands/src/client/PopupSelectView.tsx
  - ui-sidebar-documentpreview/src/client/selection-popup.ts
  - experimental/session-auto-resume/src/client/RecoveryCard.tsx
  - experimental/client-ui-forge/src/client/ChangesTab.tsx
  - 以及 tsc 报出的其他同类别位置。
- [x] 测试/辅助类型：ui-chat 的 UseGroupAction 测试夹具；ui-renderer registry 测试的 FC<object> 与 SlotComponent 的 Promise<ReactNode> 返回类型（决定调整夹具类型或按 React 19 扩展 SlotComponent 的返回类型并补测试）；其余测试辅助错误逐项修复。（registry 测试夹具改用 SlotComponent<object>；UseGroupAction 返回值改为可空 ref）
- [x] 清理检查：搜索 element.ref、inert: ''、JSX.Element、无参数 useRef；确认无新增 any/as unknown 断言。
- [ ] 可选但不在本轮强制：MutableRefObject 迁移为 RefObject、forwardRef 简化、Context.Provider 简化。
- 验收：双面 tsc 退出 0；git diff 只包含 React 19 必要迁移；不改变除 inert/ref 外的正常产品行为。

### P3 测试适配与回归测试

- [x] 更新 inert 相关断言（必要时验证 boolean inert 同时保留 aria-hidden/不可交互语义）；确认 AppFrame、TextShimmer、ImportServersDialog 用例通过。（产品代码改 boolean 后原 [inert] 断言即通过，并补断言 inert 属性值为空字符串/移除后为 null）
- [x] 复制按钮测试（CodeBlock/SearchBlock/TerminalBlock）：把 vi.advanceTimersByTimeAsync(1000) 包入 act；不要缩短等待或删除重置断言。
- [x] ref 回调测试（CodeBlock、CodePreviewSwitch）：断言 mock.calls.at(-1)?.[0] 为 null，或在 React 19 DEV 额外参数存在时只检查首个参数；不要改动产品 ref 行为来迁就测试。
- [x] ui-subagent SidebarChat：移除 Legacy Context 第二参数 {} 的期望；保留 children/session 断言。（改为断言最近一次调用的首个参数）
- [x] ModelsSection：先确认刷新后的最终 state.rows 与 addRow 是否真的不含 anthropic；若只是中间渲染记录，测试改为断言最新渲染或等待最终 flush；若产品残留旧行，则修产品逻辑。（确认最终 rows 不含 anthropic，loading 中间渲染记录导致；测试改为断言最终快照与 rerender 后的 seat 调用）
- [x] client-runtime helpers：确保异步 act/flush 稳定；不要用放宽断言解决。（本轮通过，未放宽断言）
- [x] 增补回归测试：
  - inert 属性的 DOM 存在/移除与可交互性（至少 AppFrame、TextShimmer、ImportServersDialog）。
  - Tooltip 转发 child ref 且无 element.ref 控制台警告。
  - root 级未捕获错误与 hydrate 失败路径的预期（若接入 onUncaughtError/onCaughtError，补对应测试）。（未接入自定义错误回调；既有 error boundary 测试保持通过）
- [x] 检查现有测试中的 console.error 精确次数断言，区分 React 19 新的错误报告行为与真实错误。
- 验收：pnpm run test:gui 所有测试通过（保留原有 skip 基线）；experimental/computer-use 的 React UI 测试无 React 19 新失败。（实际 794 文件 / 11,986 通过 / 1 跳过）

### P4 全量验证与交付

- [x] 官方构建与静态门：
  - pnpm run build:official
  - pnpm run test:docs
  - pnpm run hygiene
- [x] 官方构建与静态门：build:official 退出 0（560 个客户端产物，记录构建环境）；test:docs 21/21；hygiene 25/25。
- [x] 测试门：
  - pnpm run test:gui：794 文件通过 / 11,986 项通过 / 1 项跳过（含新增回归与 bug 修复测试）。
  - 重点 experimental/client-ui-*、ui-* 与 computer-use 的 UI 测试；避免把 host 环境失败混同为 React 19 失败。（相关包测试在 test:gui 中通过）
  - 录制快照/期望输出：如 React 19.2 useId 前缀或错误输出导致差异，逐条审查是否合理；仅刷新有意变更的期望。（未发现需要刷新的录制快照；未改动快照基线）
  - Web e2e：QILIN_SNAPSHOT=replay pnpm run test:web（至少覆盖 preview-boot、default-product-isolation、sidebar-right、agent-team-pulse 及 HMR 相关场景）。（目标场景结果与基线对照见 §8；agent-team-pulse、third-party-plugin、vite-entry 通过；sidebar-right 文件树修复后通过；其余失败在独立基线 worktree 同样复现）
- [ ] 手工验证 HMR：pnpm run dev:web（必要时 dev:desktop），确认 Fast Refresh、错误 overlay、组件状态保留、React 19 版本下无 element.ref/inert 警告。（dev:web 由 hmr-live 场景启动并编译成功；该场景在基线的 watermark 定位处即失败，未完成编辑热更新验证，登记为基线限制）
- [x] 桌面端验证：pnpm --dir apps/desktop run package:mac:arm64 -- --skip-notarization；确认打包内 React 版本、启动无新 web boot 失败、CLI/Office/文档预览/CUA 冒烟通过。注意 .env.macos 的代理配置需按当前网络环境确认。（退出 0；应用版本 3.1.16-rc.1；codesign 通过；CLI 离线插件、Office→PDF、skill CLI 冒烟通过，见 §8 发布记录）
- [x] 运行发布前校验（仅在准备发布时）：pnpm run release:verify --family qilin；发布动作遵守仓库发布纪律与用户指令。（用户指令发布 3.1.16-rc.1，见 §8）
- 验收清单：所有必需门禁通过；无未解释的 React 19 警告；差异只包含必要迁移；工作树干净。

### P5 后续可选升级（另开 PR/实验，不与本轮混合）

- [ ] Activity：优先评估 Office RetainedViews、PDF/Excel 隐藏 body、终端/文档标签页；目标为隐藏视图保留状态但卸载 effects、降低后台开销。需要浏览器/目标平台验证、状态保留测试与性能对比。
- [ ] useEffectEvent：从高频订阅/事件回调开始，不全局替换，不用于规避 lint 依赖检查。
- [ ] View Transitions / addTransitionType：评估页面、标签与主题切换动画；先确认浏览器/WebView 支持与 reduced-motion 策略。
- [ ] Trusted Types：若桌面/Web 要启用严格 CSP，先设计 Trusted Types 策略，再迁移 dangerouslySetInnerHTML/启动页与 Markdown 输出路径；单独安全评审。
- [ ] React Compiler：独立试验，不视为 React 19 的自动收益；评估与现有 useMemo/useCallback 规则、测试基线的关系。
- [ ] Fragment refs、文档元数据、stylesheet/preload、Context.Provider 清理：按实际需求逐项评估，收益优先级低。

## 5. 风险与回滚

| 风险 | 影响 | 对策 |
|---|---|---|
| 第三方客户端插件共享宿主 React 单例 | 外部插件若使用已移除 API/internals 会随平台升级暴露 | 升级前审计已安装插件；发布说明列出 React 19 兼容性；必要时提供迁移说明/版本提示；内部 official bundles 全部回归 |
| inert 空字符串被丢弃 | 遮罩、装饰层、隐藏对话框失去 inert 语义 | 4 个文件改 boolean；补 DOM 交互测试；不要只改测试放过产品回归 |
| element.ref 警告/未来移除 | 控制台噪声、依赖 console.error 为空的测试失败 | Tooltip 改 children.props.ref；全仓 grep 清零；补 ref 转发测试 |
| @types/react 18 残留 | 全局 JSX 命名空间被掩盖，客户端类型不干净 | 检查 pnpm why；docs/vitepress 依赖隔离；在客户端 tsconfig 验证 JSX 命名空间行为 |
| zustand 嵌套 use-sync-external-store 1.2.0 | 依赖图带 React 18 peer，可能误装第二份 React | 升级 zustand 5.1.1，或 pnpm overrides 统一 1.7.0；验证 client/store 与实际 bundle |
| Vite/plugin-react 与 HMR 未验证 | 开发体验/热更新可能与 React 19 不兼容 | 保持现有版本先验证；必要时只升 plugin-react 4.x/兼容 Vite 6 的版本，不混 Vite 大版本 |
| 错误处理与水合行为变化 | pageerror/console.error 断言变化，桌面错误上报路径变化 | 运行 Web e2e 与桌面启动；必要时配置 onUncaughtError/onCaughtError；逐条审查快照与 watchConsole |
| 无功能开关可混用 React 18/19 | 出问题无法运行时切回 | 使用独立分支/worktree；失败可回退升级提交；先发预览版本收集反馈；不原地覆盖用户数据格式 |
| 测试时序与 ref 参数差异被误判为产品 bug | 浪费排查或错误修改产品 | 按第 2.2 节归因：act、DEV 参数、Legacy Context 第二参数均为测试适配；产品只修 inert/element.ref/类型及确认的旧行残留 |

回滚策略：升级提交保持独立可 revert；不修改持久化格式；如发布后发现严重兼容问题，优先通过后续修复或在用户指令下撤回预览版本，不在热更新中混入 React 18/19 双运行时。

## 6. 交付物与记录要求

- 分支包含：依赖变更、lockfile、必要代码迁移、测试适配、回归测试、文档/README 更新（如 React 版本说明、第三方插件兼容性提示）。
- 每完成一个阶段更新本计划的 checkbox 与执行记录（命令、结果、失败归因），避免新会话丢失上下文。
- 实施中如改变默认决策（例如选择保留 zustand 4 + override，或调整 SlotComponent 返回类型），在本计划 §3 记录原因与证据。
- 发布说明需写明：React 19.3.x、移除的旧写法、第三方插件兼容性注意、验证结果与仍存在的基线限制；不自动升版或打 tag，等待用户明确发布指令。

## 7. 新会话建议起点

1. 阅读本计划，确认 §3 默认决策（尤其是 zustand 方案与 Vite/plugin-react 保持策略）。
2. 从包含本计划的 main 创建 feat/react-19-upgrade 分支或独立 worktree，从 P1 开始；先只改依赖并跑 tsc，得到实际错误清单。
3. 优先处理 P2 的 inert、Tooltip element.ref、JSX 命名空间，再机械修复 ref 类型；随后执行 P3/P4 全部门禁。

## 8. 执行记录（2026-12-27）

- P0：在含本计划的 main 上创建 feat/react-19-upgrade 分支；起点依赖为 React 18.3.1；Node v24.24.0、pnpm 12.16.1；基线数据沿用计划记录（test:gui 794 文件/11,984 通过/1 跳过、build:official 通过、test:docs 21/21、hygiene 25/25）。
- P1：88 个 manifest 更新；@types/react 默认版本包没有更老版本残留；pnpm install 成功；gen-typert 44 个产物；host/client tsc 在 --force 全量下暴露并修复 55 个类型错误后退出 0。use-sync-external-store 仅解析 1.7.0；zustand 5.1.1。
- P2：inert 4 文件改 boolean（AppFrame、TextShimmer、FontNotice、ImportServersDialog）；Tooltip 改 children.props.ref；useRef 无参 10 处补初始值；RefObject 可空性修改约 20 个辅助函数签名；registry 测试夹具 FC<object> → SlotComponent<object>；QuotePreview 与 command-chip-node 已显式 import type { JSX }。
- P3：修完 7 个 React 19 测试适配（CodeBlock/SearchBlock/TerminalBlock 计时器包 act、CodeBlock/CodePreviewSwitch ref 回调首参、SidebarChat 首参、ModelsSection 最终渲染断言、directory-browser 焦点 waitFor）；新增 Tooltip 无 element.ref 警告测试与 inert 属性值断言。最终 test:gui 794 文件 / 11,986 通过 / 1 跳过。
- 文档：ui-renderer README 中英更新 React 19.3 平台运行时与第三方插件兼容要求并重录 pairing；计划文档中的 commit hash 引用改为 tag/提交说明以通过 verify-repository-references。
- P4 静态门：build:official 退出 0；test:docs 21/21；hygiene 25/25；host/client tsc 退出 0。
- P4 Web e2e（QILIN_SNAPSHOT=replay，真实浏览器）：通过 agent-team-pulse、third-party-plugin、vite-entry。失败项用从 3.1.15-rc.5 发布后 main 创建的独立基线 worktree（React 18 + 原 rc.5 代码，重新安装并 build:official）对照复现：preview-boot（webworker 转换 tar ESM yield*）、hmr-live（watermark 定位）、default-product-isolation（180s 超时）、sidebar-right 的 5 项（全屏 bounding box 期望 1680/0 而 CSS 为 calc(100vw+1px) 的 -1/1681、capacity-closed、session wrap aria-pressed、context menu）均在基线同样失败；assembled-boot jsdom 期望测试在基线同样在 teardown 挂起，image-display 夹具与 rc.5 workspace 快照不一致。以上登记为既有基线限制，不归因于 React 19。
- 用户反馈 bug 修复：
  - 文件标签页空白：rc.5 的 ui-sidebar-files 在 hosts.load 中访问 ctx.remote.fileHosts 但未注入 remote:fileHosts，slot 错误边界吞掉渲染异常。修复为在 inject 中加入 remote:fileHosts、package.json 增加 api-workspace-controller 的 qilin.client.inject/devDependency，并更新 apply 测试提供与断言；真实浏览器调试确认错误消失，sidebar-right 文件树用例由失败转为通过。
  - 发送截图后消息不显示图片：ui-attachment 只注册了 conversation.message.images，未给用户消息的 conversation.chat.user.images 槽位注册 MessageImages。补注册并更新 plugin 测试；临时真实浏览器场景（保存真实 PNG 附件并以用户消息追加）验证 [data-align="end"] img 以 blob URL 显示。
- 发布（用户指令 3.1.16-rc.1）：feat 分支 ff 合入 main 并推送；版本提交「release(qilin): 3.1.16-rc.1」（419 个 manifest 统一版本，release:verify 417 个发布成员通过）；推送注释 tag `v3.1.16-rc.1`；GitHub 预发布 <https://github.com/kkutysllb/QiLin/releases/tag/v3.1.16-rc.1> 附发布说明 `/Users/libing/kk_Projects/.artifacts/QiLin/RELEASE_NOTES-3.1.16-rc.1.md` 与桌面端附件（dmg 366,778,891 字节 / zip 459,747,542 字节）。触发 `Release publish (qilin)` run 52104779874：Pack npm tarballs 成功；Publish tarballs 成功；首次 Verify published resolution 因 `@qilin-agent/wecom` 注册表传播延迟报缺失，重跑失败作业后 Verify published resolution 成功，workflow 结论 success；npm `@qilin-agent/cli` 的 `next` 指向 `3.1.16-rc.1`。桌面端：`pnpm --dir apps/desktop run package:mac:arm64 -- --skip-notarization` 退出 0（打包记录 2026-12-27T11-56-14.679Z-GOz5MD，干净提交「release(qilin): 3.1.16-rc.1」），Info.plist 版本 3.1.16-rc.1，`codesign --verify --deep --strict` 通过，打包内 runtime 冒烟通过。
