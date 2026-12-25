# 插件管理改为独立主页面计划

日期：2026-12-18
基线：`main` `v3.1.13-rc.2`+9（网页搜索插件对齐，工作树干净）。

## 1. 需求与现状

- 用户要求：主界面侧边栏的「插件管理」打开独立的中心页面，沿用现有插件管理页的样式与布局；设置页中删除「插件管理」这一节，不再锚定设置页。
- 现状：`packages/client/ui-plugin-manager/src/client/index.ts` 同时注册 `sidebar.panellist` 与 `settings.section`（id `plugins`，order 15）；`ui-sidebar` 的 `selectPanel` 看到 `settings.section` 里有同名 id 就调用 `ctx.settingsShell.open(id)`；`pluginNavigation` 也调用 `ctx.get('settingsShell')?.open(PANEL_ID)`。
- 主界面已有成熟的独立全局页面机制：`ui-layout` 的 keyed `main` 槽位以 `key: MainPanelId` 渲染页面（`ui-model-selection` 的 `model-manager`、`ui-schedule` 的 `schedules` 都这样做），`sidebar.panellist` 的 id 与 `main` key 对应；点击侧栏时 `ui-sidebar` 会 `ctx.layout.selectPanel(id)`。
- `PluginManagerPage` 的样式（`.page`/`.pageBody`/`.pageBar`）已支持独立宿主：sticky 背景用 `var(--qilin-page-surface, var(--qilin-alias-bg-base))`，在设置页内由设置壳提供 layer-2，独立后回落到框架基底；页面根满高满宽。

## 2. 改动范围

1. `packages/client/ui-plugin-manager/src/client/index.ts`
   - `settings.section` 注册改为 `main` keyed 注册：`key: PANEL_ID`，保留原有 `store`、`inject`、`children`（`plugins.add.actions`、`plugins.tab`、`plugins.item`、`plugins.item.control`、`plugins.bundle.activation`、`plugins.bundle.config`、`plugins.row.config`、`plugins.detail.actions`、`plugins.detail.badge`、`plugins.detail.section`）和 `PluginManagerPage` 组件。
   - `sidebar.panellist` 注册保持不变（id `plugins`、order 30、label 插件管理）。
   - `inject` 增加 `layout`；`pluginNavigation.openList/openBundle/openItem` 从 `settingsShell.open(PANEL_ID)` 改为 `ctx.layout.selectPanel(PANEL_ID)`。
   - 移除不再使用的 `ui-settings-general` 类型/依赖注入；更新模块注释。
2. `packages/client/ui-plugin-manager/src/client/PluginManagerPage.tsx`：props 类型 `PropsRuntime<'settings.section'>` → `PropsRuntime<'main'>`，组件与样式保持不变。
3. `packages/client/ui-settings-plugins/src/client/index.ts`：删除为设置页「插件管理」节提供的 `settings.section.icon` 图标注册、`PluginsNavIcon` 及不再需要的 React/图标/PropsRuntime 导入；保留三个官方配置页卡片。
4. `packages/client/ui-settings-general/src/client/SettingsRoot.tsx`：移除 `navIcon` 中 `plugins` 特例；清理 `SettingsRoot.module.css` 中仅供插件管理在设置页内使用的 `--qilin-page-surface` 注释/变量（若测试或样式不依赖）。
5. `packages/client/ui-plugin-manager/package.json`：`qilin.client.inject` 增加 `@qilin-agent/client-ui-layout`，移除 `@qilin-agent/client-ui-settings-general`。
6. 测试与 golden：
   - `packages/client/ui-plugin-manager/tests/browser-plugin.client.spec.tsx`：更新 bench（提供 `layout.selectPanel` spy、声明 `main`/`sidebar.panellist` 槽位），断言页面注册在 `main` key `plugins`、导航调用 `selectPanel(PANEL_ID)`、无 `settings.section` 注册；更新 inject 断言。
   - `packages/client/ui-settings-plugins/tests/apply.client.spec.ts`：删除设置页图标用例/声明，保留卡片测试。
   - `apps/web/tests/plugin-config.e2e.ts`、`apps/web/tests/plugin-manager.e2e.ts`：打开方式从「设置弹窗 → 插件管理节」改为「主侧栏全局面板 → 插件管理」；同步因页面位置变化而失效的计数/文案断言；必要时刷新 `[data-plugin-panel]` golden（如页面内容未变则保持不变）。
   - 检查 `ui-settings-general`/`ui-sidebar` 单测中合成 fixture 是否受影响并按需更新。
7. 文档：`ui-plugin-manager`、`ui-settings-plugins` 的 README 双语与 i18n 记录更新；若设置壳 README 提及插件管理节同步。
8. 生成/验证：按需运行 `gen-client-catalog` 等目录再生；`tsc -b` host/client、受影响 vitest、oxlint、`pnpm run build`、浏览器 `plugin-config`/`plugin-manager` 用例与相关门禁。

## 3. 非目标与约束

- 不改变插件管理页内部结构、组件样式、文案、交互或配置页卡片；只改变宿主/入口（设置页 → 主页面独立面板）。
- 保留 `ui-sidebar` 的通用 `settings.section` 重定向逻辑（供其他仍驻留设置页的入口使用）；仅让 `plugins` 不再注册设置节。
- 设置页仍保留「内置插件」（`ui-settings-plugins`，Bash/Git/AgentLoop/Subagent/网页搜索等配置页），与插件管理主页面区分。

## 4. 验收标准

- 主侧栏「插件管理」点击后选中 `plugins` 主面板，中心列显示原插件管理页（样式、滚动、页头/页签/详情不变），左侧主侧栏保持可见，不弹出设置层。
- 设置页侧栏不再出现「插件管理」，进入设置仅显示其余节；设置页 DOM 内不再渲染插件管理节。
- 插件管理内的 `pluginNavigation.openList/openBundle/openItem` 与外部入口（如 entry-customization、forge、voice-input、插件安装/详情）仍能打开对应列表/详情。
- 单测、类型检查、构建与相关浏览器用例通过；无新增基线失败。

## 5. 执行状态

- 待开始。

## 6. 执行结果

- 主页面注册：`ui-plugin-manager` 将 `PluginManagerPage` 注册到 keyed `main` 槽位（`key: 'plugins'`），保留原有 store、inject 与全部 `plugins.*` 子 slot；侧栏 `sidebar.panellist` 的 id/order/label 不变。
- 导航：`pluginNavigation.openList/openBundle/openItem` 先设置共享导航 store，再调用 `ctx.layout.selectPanel(PANEL_ID)`；`inject` 增加 `layout`，`qilin.client.inject` 以 `@qilin-agent/client-ui-layout` 替换 `@qilin-agent/client-ui-settings-general`。
- 设置页移除：删除 `settings.section` 注册（不再有 id `plugins` 的设置节），删除 `ui-settings-plugins` 的 `settings.section.icon`（id `plugins`）图标注册；`SettingsRoot` 移除 `plugins` 专用 glyph 分支。设置壳通用 redirect 逻辑保留。
- 页面与样式：`PluginManagerPage` 只将 runtime props 从 `PropsRuntime<'settings.section'>` 改为 `PropsRuntime<'main'>`；未改组件结构、CSS 或文案；sticky 页头在独立宿主下使用 `--qilin-page-surface` 的 base 回退，页面根满高满宽，实际浏览器截图验证布局与样式保持不变。
- 测试：更新 `browser-plugin.client.spec.tsx`、`components.client.spec.tsx`、`ui-settings-plugins` apply 测试、`ui-settings-general` root/shell 测试；`plugin-manager.e2e.ts` 改为从主侧栏「插件管理」打开，7/7 通过（包含新增「设置页导航不含插件管理」断言），并同步当前卡片数量/标题与刷新 `manager.expected.md`/`live-enabled.expected.md`；`plugin-config.e2e.ts` 改为从主侧栏打开，官方卡片与搜索/获取 provider 选择等 9/11 通过，剩余 2 项为既有基线（子智能体解释文案、社区 fixture 行未出现）。
- 文档：更新 `ui-plugin-manager`、`ui-settings-plugins`、`client/web`、`client/hmr`、`client/modules` README 双语、`docs/cookbook/adding-a-settings-card` 双语与 i18n 配对；重生成 `kylin-client-runner` slot catalog。

## 7. 六维审计

- 死代码：删除设置节注册、专用图标组件与 `SettingsRoot` 的 plugins glyph 特例；无新增 TODO/FIXME。
- 冗余代码：复用现有 keyed `main` 面板机制与 `ctx.layout.selectPanel`，没有新增页面容器或复制样式。
- 安全漏洞：未改认证/权限或 Remote 面；插件管理仍通过既有 Remote 与 profile 权限读写。
- 功能断点：侧栏插件管理进入独立主面板；设置页无该节；`pluginNavigation` 及外部入口（entry-customization、forge、voice-input 等）仍可用；`plugin-manager.e2e.ts` 全通过。
- 接线遗漏：`main` slot、`sidebar.panellist`、包 manifest `qilin.client.inject`、slot catalog、README 与测试均已同步；未改 CSS 宿主契约。
- 业务逻辑断点：设置页不再列出/渲染插件管理节，插件管理页保持原列表、页签、详情与配置页能力；重连/卸载时页面注册与导航 provider 随 fiber 释放（单测覆盖）。

## 8. 验证记录

- `pnpm exec tsc -b tsconfig.host.json`、`tsconfig.client.json`：通过。
- 变更文件 `run-oxlint`：0 warnings / 0 errors。
- `pnpm run build`：通过（461 client artifacts）。
- `pnpm exec vitest run packages/client/ui-plugin-manager packages/client/ui-settings-plugins packages/client/ui-settings-general packages/client/ui-sidebar`：171 文件 / 2023 项通过。
- 浏览器：`plugin-manager.e2e.ts` 7/7 通过；`plugin-config.e2e.ts` 9/11 通过（2 项既有基线失败已记录）。
- 门禁通过：`verify-package-meta`、`verify-client-ui-i18n`、`verify-client-catalog`、`verify-remote-assembly`、`verify-typert-face-dependencies`、`verify-default-product-isolation`、`verify-source-artifacts`、`verify-css-tokens`、`verify-package-readme-model-experience`、`verify-module-graph`、`verify-plugin-packages`、`verify-tool-catalog`、`verify-config-catalog`、6 个受影响文档对的 translation pairing、`git diff --check`。
- 既有基线红项：`verify-package-dependencies`（cua 16 条）、`verify-cordis-config`（cua-macos/cua-windows 4 条）及 `plugin-config.e2e.ts` 的 2 个既有失败保持原状。
