# 自动化任务与 DSH 最新版对齐计划

日期：2026-12-16
目标版本：本地上游 `deepseek-harness` 0.3.0-rc.2（master）。
用户目标：截图中的「自动化任务」页面与功能与 DSH 最新版对齐。

## 现状与差异

- QiLin 已具备 `schedule` 服务、`tool-schedule` 工具、`client-ui-schedule` 页面和可选 `schedule-bundle`，但停留在较早的上游版本。
- 上游新增/更新：
  - `schedule/schedule`：新增 Source 投递 API（`submit`、`SourceError`、`AutomationCandidate`、10 MiB JSON 限制、任务忙/不存在/未激活错误码）、独立 `TimeSource` 计时源、集中清理失败包装 `rethrowAfterCleanup`（保留原始失败）、`ScheduleCatalogEntry` 与投递记录语义更新、`ScheduleRuntime` 重构为时间回调驱动。
  - `schedule/tool-schedule`：工具定义注释与错误语义对齐；上游新增的 `guidance` / `host` 工具协议字段为 QiLin 当前 tools API 所无，不移植字段，仅保留 QiLin 等价系统提示段。
  - `client/ui-schedule`：
    - 空列表展示 8 个内置推荐任务（两列、图标、标题、描述、默认时间），点击后在新会话/当前空白会话预填本地化请求。
    - TaskManagerPage、TaskDetail、TaskEditorFields、TaskMenu、RuleSelectRow、DeliveryHistory 等页面与样式更新；更完整的冲突处理、目标/时间编辑、记录分页与空态；统一控件圆角、窄屏边距与弹层样式。
    - 搜索改为 `@qilin-agent/util-text-search` 的多语言模糊搜索（需新增该工具包并引入 `fuzzysort`）。
    - 8 种界面语言（中、英、日、西、法、德、俄、葡）：`locales.ts`、`task-manager-locales.ts`、新增 `recommendation-locales.ts`、`RecommendationArtwork.tsx`、`ScheduleRecommendations.tsx`，以及包级 `locale/*.json`。
  - 文档：`packages/schedule/schedule`、`tool-schedule`、`client/ui-schedule` 的 README 与 `docs/subsystems/schedule` 需要同步。

## 施工分解

1. **新增 `packages/util/text-search`**：从上游移植 301 行多语言模糊搜索包、测试与 README，rescop 为 `@qilin-agent/util-text-search`，补 tsconfig 路径/引用与 `fuzzysort@4.0.2` 依赖。
2. **Schedule 服务**：移植上游 `index.ts`、`runtime.ts`、`time-source.ts`、`source-types.ts`、`source-error.ts`、`cleanup-failure.ts` 与 JSDoc 更新；保留 QiLin 的 Session/Agent 与品牌/存储适配；新增 `source-delivery.spec.ts`、`time-source.spec.ts`、`fixtures/source*`，更新 `cleanup-failure.spec.ts`、`controller-binding.spec.ts` 等既有测试。
3. **tool-schedule**：同步上游错误语义、文案/JSDoc 与 locale（如适用）；不引入 QiLin tools API 没有的 `guidance` / `host` 字段。
4. **UI**：以 0.3.0-rc.2 的 `packages/client/ui-schedule` 为源，移植 `src/client` 全部文件、测试、8 语言 locale 与 package 元数据；rescop 包名与 import 路径为 QiLin 已有导出（`client-ui-primitives`、`client-ui-slots` 用根导出，其余既有 `/client` 子路径保留）；React 保持 QiLin 的 18 兼容写法。更新 bundle 卡片文案/元数据（无需新增组合包）。
5. **文档与生成物**：更新三包 README en/zh、`docs/subsystems/schedule.{md,zh.md}`、可能的事件/工具/配置/API 目录；运行 `gen-typert`、`gen-tool-catalog`、`gen-config-catalog`、`gen-kylin-catalog`、`gen-client-catalog`、`gen-doc-graphs`、`gen-module-graph` 等并核对 pairing / type-equiv / doc-refs。
6. **验证**：`packages/util/text-search`、`packages/schedule/schedule`、`packages/schedule/tool-schedule`、`packages/client/ui-schedule` 聚焦测试；`tsc -b tsconfig.host.json`、`pnpm run build`、`test:docs`；相关 Remote/目录/依赖/翻译配对门禁；Web UI 截图或 e2e 验证推荐卡片渲染（如环境允许）。

## 验收标准

- 空列表（已开启）在页面控件下显示八个推荐任务卡片，点击填充可发送的本地化任务请求（不自动发送）。
- 自动化任务页面其它视图（暂停、已结束、全部、详情编辑、记录、删除确认、链接会话、头部时钟、行标记、右栏任务页、Turn 卡片）与上游最新版行为一致。
- `ctx.schedule.submit(id, { text })` 可向已有活动任务投递观察值，保持任务定时 occurrence 不变，写入投递记录，拒绝超限/不存在/未激活/忙/关闭状态，并返回对应 `SourceError` code。
- 全部目标包测试与类型检查/构建通过，文档与生成物一致，提交并推送 QiLin main。

## 边界

- 上游 `tool-schedule` 的 `guidance` / `host` 是 0.3 系列工具运行时新协议；QiLin 当前 tools API 未实现，保持等价提示与独立工具行为，不修改 core tools。
- 上游 `time-source` 为内部模块，不新增用户配置。
- `dsh-kylin-automation` 与本流程的独立并存关系不变。

## 执行结果

- 新增 `packages/util/text-search`（22 测试通过），并在 `packages/client/tsdown.client.ts` 的 inline-safe 白名单登记该纯库。
- `schedule/schedule` 与 `tool-schedule` 通过上游 Source/时间源/清理失败移植；新增 `source-delivery.spec.ts`（41 例）与 `time-source.spec.ts`（9 例），既有测试适配后全部通过。上游依赖完整 app-boot/Loader 的 `fixtures/source*` 启动夹具与 native+ptc 双注册表测试未移植；QiLin 的 `ScheduleId()` 构造器与 `schedule/resolve-agent` waterfall 兼容入口保留。
- `client/ui-schedule` 移植 0.3.0-rc.2 源码、样式、8 语言字典与 25 个测试文件；空列表显示 8 个两列推荐任务，点击通过新会话预填本地化请求（不自动发送），任务搜索与时区选择使用多语言模糊搜索。
- QiLin `client-locale` 当前内置可选语言仍只有 zh/en；ui-schedule 的六种新增字典和 locale 元数据已就绪，但更多语言选项需要后续跨包补齐其他客户端字典，不在本次自动化任务范围内。
- 验证：`util/text-search`、`schedule/schedule`、`tool-schedule`、`client/ui-schedule` 聚焦 vitest 56 文件 / 1697 用例通过；`tsc -b tsconfig.host.json` 通过；`pnpm run build` 通过；`test:docs` 相关门禁（翻译配对、文档引用、Markdown 链接、文档标准、模型体验、目录生成等）通过。
