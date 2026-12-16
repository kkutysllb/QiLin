# 子智能体设置页与 DSH 最新版对齐计划

日期：2026-12-16
目标版本：本地上游 `deepseek-harness` 0.3.0-rc.2（master）。
用户目标：截图中的「子智能体」插件设置页面 UI 和功能与 DSH 最新版对齐。

## 现状与差异

- QiLin 目前把子智能体设置内嵌在旧包 `packages/client/ui-settings-plugins` 中，使用旧版 `PluginConfigForm`、仅中英文文案，默认模型选择器只在「允许 Agent 为子智能体选择模型」开启后显示，且只能从已授权模型中选择。
- 上游 0.3.0-rc.2 已将其拆成独立包 `packages/client/ui-settings-subagent`：
  - 页面标题/描述/文案更新为「子智能体」「设置子智能体的递归层级、数量和模型。」等 8 语言版本。
  - **运行限制**保持最大递归深度与并行上限，增加实时校验（非负/正整数、范围提示）、`已覆盖` 与 `恢复默认`。
  - **模型选择**：默认子智能体模型选择器始终显示，可选择目录中的任意可用模型或「与父智能体相同」；保存的默认模型在适配器不可用时仍保留为「已保存但当前不可用」；模型授权开关控制 Agent 可选模型，启用时至少要选一个模型；目录加载失败/部分失败、重试、连接重置与 settings 变化刷新逻辑补齐。
  - 使用共享 `SettingsForm`，统一页脚保存/放弃/冲突处理；两个命名空间 `subagent` 与 `subagent-model-selection-settings` 独立写入。
  - 新包注册 `plugins.item` 的 `subagent` 页面，旧 `ui-settings-plugins` 不再负责子智能体卡片。
  - 上游后端把模型选择配置字段从 QiLin 的 `defaultRoute` 改名为 `defaultModel`；QiLin 的 `subagent` 子路由偏好钩子继续读取该字段并提供给子智能体。
- QiLin 没有 `remote.models` 命名空间；页面模型目录继续通过现有 `remote.session.modelCatalog()` 获取，协议字段一致。

## 施工分解

1. **新增 `packages/client/ui-settings-subagent`**：从上游复制源码、测试、8 语言 locale 与 README，rescop 为 `@qilin-agent/client-ui-settings-subagent`；适配 QiLin 客户端导出路径（`client-ui-primitives`、`client-ui-slots` 使用根导出）与 React 18；控制器模型目录调用改为 `ctx.remote.session.modelCatalog()`；保持与 QiLin `configForms`/`SettingsForm` 接口兼容。
2. **设置后端**：`packages/subagent/tool-subagent/src/model-selection-settings.ts` 的配置字段 `defaultRoute` → `defaultModel`，`defaultRoute()` 方法继续返回该配置供 QiLin manager 偏好钩子使用；更新 `tool-subagent` 测试与文档中的字段名，保持现有模型授权/默认路由行为与 QiLin 兼容测试。
3. **旧包清理与页面注册**：从 `ui-settings-plugins` 移除 SubagentCard 及其控制器/测试/文案，只保留其余页面；`web-app` 增加新包依赖与 `cordis.patch.yml` 挂载行；补充 `tsconfig.base.json` / `tsconfig.client.json` / `tsconfig.host.json` / 测试运行装配引用；调整旧页面 order 避免与新页面冲突（按上游顺序）。
4. **文档与生成物**：更新 `ui-settings-plugins` README、新包 README、相关 `docs/subsystems` 与配置目录/模块图/Typert/客户端目录；运行文档门禁。
5. **验证**：新包与旧包、`tool-subagent`、`subagent` 聚焦 vitest；`tsc -b tsconfig.host.json`；`pnpm run build`；`pnpm install --frozen-lockfile`；`test:docs` 相关门禁；提交并推送。

## 验收标准

- Plugins 页官方组中「子智能体」页显示最新布局：运行限制、始终可见的默认子智能体模型选择、模型授权开关与模型列表、统一保存按钮；中文文案与截图一致。
- 默认模型可独立于授权开关保存（含「与父智能体相同」），后端 `defaultModel` 生效；授权开关/允许列表/默认模型的保存、校验、冲突、目录失败重试均与上游行为一致。
- 旧 `ui-settings-plugins` 不再重复注册或打包 SubagentCard；其他设置页不受影响。
- 类型检查、构建、聚焦测试和文档门禁通过，提交推送 QiLin main。

## 边界

- QiLin 的内置语言目录仍只有中/英文；新包 8 语言字典与 locale 元数据齐备，更多语言选项由 QiLin 共享 locale 层后续补齐。
- QiLin 没有上游的 `remote.models` 命名空间；使用既有 `remote.session.modelCatalog()` 等价能力，不新增 Host Remote。
- 不移植上游与本设置页无关的 `tool-subagent` 预设选择（PresetSelection）、`modelSelection` 配置改名等周边重构；保持 QiLin 现有 `modelSelectionSettings` 配置与 manager 默认路由钩子兼容。

## 执行结果

- 新增 `@qilin-agent/client-ui-settings-subagent` 独立包：完整移植上游 0.3.0-rc.2 的页面、3 个控制器、样式、8 语言字典与 3 个测试文件（47 用例）。`remote.models.catalog()` 适配为 QiLin 现有 `remote.session.modelCatalog()`；React 保持 18。
- `SubagentModelSelectionConfig` 的配置字段改为 `defaultModel`，`defaultRoute()` 方法保留并继续为 QiLin `subagent` 服务提供默认子路由；`tool-subagent` 测试 142/142 通过。
- 从旧 `ui-settings-plugins` 移除内嵌 SubagentCard 及其控制器与文案，保留其余设置页；旧包剩余测试 72/72 通过；页面顺序调整为 子智能体 → 网页搜索 → Agent 循环 → 终端（Git 页面保留在后）。
- `web-app` 已挂载 `ui-settings-subagent`，并补齐 tsconfig、lockfile、依赖目录、slot 目录、文档与 README 翻译配对；`web-e2e` 的子智能体文案和 ARIA 快照同步为最新版。
- 验证：聚焦测试（`ui-settings-subagent`、`ui-settings-plugins`、`tool-subagent`）14 文件 / 261 用例通过；`tsc -b tsconfig.host.json` 通过；`pnpm run build` 通过；`pnpm install --frozen-lockfile --ignore-scripts` 通过；文档/目录/翻译配对/导出 JSDoc/type-equiv/doc-refs 等门禁通过。
