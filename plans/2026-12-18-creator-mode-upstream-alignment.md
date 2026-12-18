# 创造模式并入编码模式后的上游对齐与文档清理计划

日期：2026-12-18；基线 `main` `58583191e3`；上游 DSH `dsh-v0.3.0-rc.4`/`9e7a095561`。差异分析见 `plans/2026-12-18-creator-mode-upstream-alignment-delta-analysis.md`。

## 1. 已确认决定

- 作者（2026-12-18）：「1，清理下文档，同时创造模式虽然合并但是要和 DSH 最新版本对齐」：保持「创造模式已合并进编码模式」不拆分；清理陈旧文档/注释；把合并后的创造能力与上游 rc.4 Creator（`cordis` preset）对齐。

## 2. 批次

### B1 技能移植（创造模式对齐主体）
- 用上游 rc.4 `packages/preset/agent-preset/skills/dsh-doc`（45 个文件）移植为 `coding/skills/qilin-harness-doc/`：`SKILL.md`、references（`locate-docs`、`compositions`、`plugin-development`、`version`、`host-plugin`、`upgrading`、`practices`、`verification` 等按 QiLin 事实改写/品牌适配），模板（`qilin.bundle.patch`/`qilin.client`/`@qilin-agent/*` 包名）；删除旧 `cordis-plugin-development`、`cordis-composition-reference`、`editing-cordis-compositions`。
- 用上游 rc.4 `dsh-upgrade-plugin` 移植为 `qilin-upgrade-plugin/SKILL.md`（指向 `../qilin-harness-doc/references/upgrading.md`、`version.md`）。
- `scripts/gen-plugin-packages.ts` 的 OUT 改到 `.../coding/skills/qilin-harness-doc/references/packages.md` 并再生；更新 `tests/skills.spec.ts` 路径与断言、`tests/shipped-root.spec.ts` 对新技能的期望。
### B2 coding preset 与 tool-kylin 对齐
- `coding/agent.cordis.yml`：persona 改为上游 Creator 风格的短前缀（QiLin 品牌 + `You help the user customize QiLin itself.`）；补齐上游 Creator 的 `tool-plugin-market` 条件行（`@qilin-agent/plugin-market/tools`，`disabled: !!js "!ctx.get('profileContext')"`）；保留合并态的 `tool-presentation mode: coding` 等编码能力。
- `tool-kylin`：移除 `tool:cordis` system prompt 引导段与 `prompt.ts`，`inject` 去掉 `systemPrompt`；无 Agent 时抛 `ToolContextUnavailableError`；保留 QiLin 本地 host/providers/api-catalog 实现（上游 `host: 'independent'` 在 QiLin 工具 API 中无对应字段，登记为差异化项）。同步测试、README 双语与工具目录。
### B3 文档清理与代码残留
- `ui-workspace` README 双语删除「包括创造模式」；`product-analytics` README 双语与 `events.ts` 的 `AnalyticsPreset`、`ui-agent-preset/src/client/analytics.ts` 及测试清理 `creator`/`minimal` 死映射（仅保留 `coding`、`standard`、`other`）。
- `ui-agent-preset` README 双语：Creator 命名改创造入口说明、自指 `cordis` preset 改 `coding` preset；`shipped-preset.ts` 注释更新（交付两个 preset，创造入口暂存 `coding`）。
- `plugin-manager`、`tool-kylin`、`extensions`、`plugin-market-bundle`、`ui-entry-customization` README 双语与 `cordis.patch.yml` 注释、`standard/agent.cordis.yml` 注释、`docs/user/develop/practice/dynamic-kylin` 双语的「创造模式/Creator/ptc」旧称改为编码模式/coding（创造入口作为功能名称保留处说明「创造入口」）。
- 更新受影响 README 的 i18n 配对记录。
### B4 验证
- 单测：`packages/preset/agent-presets`、`packages/extensions/tool-kylin`、`packages/client/ui-agent-preset`、`packages/api/product-analytics`、相关调用的 `packages/client/ui-workspace`。
- 快照：刷新并回放 `snapshots/web/ptc-round`、`snapshots/session/cordis-inspect-jsdoc` 等读取到 `coding` preset/system prompt/skill 目录的录制会话；复核 diff。
- `tsc -b` host/client、变更文件 oxlint、`pnpm run build`、`verify-translation-pairing`（改动对）、`verify-plugin-packages`、`verify-tool-catalog`、`verify-config-catalog`、`verify-package-meta`、`verify-package-readme-model-experience`、`verify-client-ui-i18n`、`verify-module-graph`、`verify-client-catalog`、`git diff --check`；记录既有基线红项。
- 六维审计（死代码/冗余/安全/功能断点/接线遗漏/业务逻辑）并回写本计划。

## 3. 风险与完成标准

- 风险：技能移植体量大且引用/链接多；`skills.spec.ts` 会检查技能正文低于 pruner 阈值、引用文件存在、模板可解析；需逐项通过。
- 风险：persona 与 tool-kylin 引导移除会改变 `coding` 会话的系统提示与 skill 目录快照；用刷新 + 人工复核处理。
- 风险：`gen-plugin-packages` OUT 变更后旧 `packages.md` 必须删除、生成脚本注释与测试同步。
- 完成标准：文档无陈旧 Creator/creator preset/ptc 预设说法；`coding` preset 的创造能力对齐上游 rc.4（新 qilin-harness-doc / qilin-upgrade-plugin 技能、persona、plugin_market 条件行、tool-kylin 行为）；全部聚焦测试/类型/构建/门禁通过或仅剩既有基线红项。

## 4. 执行状态

- B1：待开始。
- B2：待开始。
- B3：待开始。
- B4：待开始。

## 5. 执行结果与偏差说明

- B1：已完成。新增 `qilin-harness-doc`（SKILL.md + 17 份 references + 上游 27 个模板文件/多语言资源）与 `qilin-upgrade-plugin` 技能；按 QiLin 事实重写 `locate-docs`、`compositions`（目录式 preset，不迁移到上游声明式 preset 架构）、`plugin-development`、`host-plugin`、`version`（QiLin 检查 `@qilin-agent/*` 运行时 peer，不读 `engines.dsh`）、`upgrading`、`verification`；其余参考做品牌/包名/令牌替换。删除旧 `cordis-plugin-development`、`cordis-composition-reference`、`editing-cordis-compositions` 三技能；`gen-plugin-packages.ts` 输出改到新技能 references 并重新生成 `packages.md`（612 行）。技能名为 `qilin-harness-doc` 而非上游 `dsh-doc`：QiLin 已有仓库开发技能 `.agents/skills/qilin-doc`（project rank 200 会遮蔽 custom rank 300），且 `dsh-*` 品牌需去除。
- B2：已完成。`coding` preset persona 对齐上游 Creator 的短前缀 `You are a coding agent powered by the {{model}} model. You help the user customize QiLin itself.`；新增 `tool-plugin-market` 行（`@qilin-agent/plugin-market/tools`，`disabled: !!js "!ctx.get('profileContext')"`），并把 `@qilin-agent/plugin-market` 加入 `packages/bundle/base/package.json` 与 `apps/cli/package.json` 依赖，否则按需组合包未启用时 preset 无法解析该行；保留合并态的 `tool-presentation mode: coding`、`run_code` 与全部编码能力。`tool-kylin` 移除 `prompt.ts` 与 `tool:cordis` system prompt 段、`inject` 去掉 `systemPrompt`、无 Agent 时抛 `ToolContextUnavailableError`；QiLin `ToolDefinition` 无上游 `host: 'independent'` 字段，未添加；测试验证 `inject` 与无 Agent 行为、README 双语更新。
- B3：已完成。清理 `ui-workspace`、`product-analytics`（README 双语 + `AnalyticsPreset` 移除 `creator`/`minimal`）、`ui-agent-preset`（README 双语 + `analytics.ts` 移除 `@qilin-agent/kylin → creator` 与 `minimal` 映射 + 测试重命名）、`ui-conversation/submission-analytics.ts`、`boot/plugin-manager`、`extensions/tool-kylin`、`extensions`、`experimental/plugin-market-bundle`（README 双语与 patch 注释）、`ui-entry-customization`、`docs/user/develop/practice/dynamic-kylin` 双语的陈旧 Creator/创造模式/`ptc` 说法；`standard/agent.cordis.yml` 注释 `ptc` → `coding`；`shipped-preset.ts` 注释更新为交付两个 preset、创造入口暂存 `coding`；`verify-preset-copy.ts`、`verify-package-readme-model-experience.ts`、`rescope-vendor.ts` 注释/清单同步。
- B4：已完成。
  - 单测：`packages/preset/agent-presets packages/extensions/tool-kylin packages/client/ui-agent-preset packages/api/product-analytics packages/client/ui-conversation packages/bundle/base` 70 文件 / 1057 测试通过；`apps/cli/tests/web-agent-presets.e2e.ts` 30/30 通过。
  - 快照：`snapshots/session/skill-load/session.v8.jsonl` 与 `headless.snapshot.ts` 的 skill setup 改到 `qilin-harness-doc` 并刷新通过；`snapshots/session/cordis-inspect-jsdoc/system-prompt.expected.md`（advanced header pin）刷新移除旧 guidance；`snapshots/web/ptc-round/{session.v8.jsonl,system-prompt.expected.md}` 与 `snapshots/web/ptc-escalation-approved/session.v8.jsonl` 刷新并在 replay 模式通过；`apps/web/tests/skill-tool-row.e2e.ts` 改用 `session.v8.jsonl` + 新技能名与内容断言并刷新 golden，replay 通过；SDK 快照 28/28 replay 通过（已回退仅由时钟引起的 `multi-turn/writer.expected.jsonl` 噪声 diff）。
  - `tsc -b tsconfig.host.json` / `tsconfig.client.json` 通过；变更面 oxlint 0 错；`pnpm run build` 通过（461 client artifacts）。
  - 门禁通过：`verify-package-meta`、`verify-client-ui-i18n`、`verify-client-catalog`、`verify-remote-assembly`、`verify-typert-face-dependencies`、`verify-default-product-isolation`、`verify-source-artifacts`、`verify-css-tokens`、`verify-package-readme-model-experience`、`verify-module-graph`、`verify-plugin-packages`、`verify-tool-catalog`、`verify-config-catalog`、`verify-preset-copy`、11 个受影响文档对 translation pairing、`git diff --check`。
  - 既有基线项：`verify-export-jsdoc` 2 条既有缺失（`SlotTestRuntime.dispose`、`ContentToolFixtureOptions`）；web 套件中的 cua-macos 未声明告警与 `present.e2e.ts` 既有 UI 注入噪声保持原状。
- 偏差：① `tool-kylin` 未添加 `host: 'independent'`（QiLin 工具 API 无此字段）；② `tool-skill.excludedSkills: [official-plugins, personalized-pages]` 未移植（QiLin 技能包不含这两个名字）；③ 技能名 `qilin-harness-doc`/`qilin-upgrade-plugin` 替代上游 `dsh-doc`/`dsh-upgrade-plugin`；④ `plugin_market` 预设行带来的依赖声明添加到 base/cli manifest；⑤ `coding` preset 保留 `tool-presentation mode: coding` 等编码模式能力（合并态）；⑥ `docs/upgrade-guide` 无生成索引按 QiLin 现状写入技能。

## 6. 六维审计

- 死代码：旧三份创造技能与 `tool-kylin/src/prompt.ts` 已删除；`AnalyticsPreset` 与两处 analytics switch 的 `creator`/`minimal` 死分支已清理；无新增 TODO/FIXME。
- 冗余代码：技能内容以单一 `qilin-harness-doc` 承载，旧三技能合并去重；preset 复用现有 `tool-plugin-market` 行与 `pluginContext` 条件；未引入上游声明式 preset 框架。
- 安全漏洞：技能明确只在用户要求时写入/安装、读取只读、不猜环境变量/安装路径、不更改认证；`plugin_market` 行保持只读工具且缺少服务时不注册；`tool-kylin` 无 Agent 时返回 `TOOL_CONTEXT_UNAVAILABLE`。
- 功能断点：`coding` preset 提供上游 Creator 的 persona、`qilin-harness-doc`/`qilin-upgrade-plugin` 技能、`plugin_market` 条件行与移除自有 prompt 后的 `tool-kylin`；`standard` 保持原生工具普通模式且无创作面；CLI e2e 与 Web coding 快照均通过。
- 接线遗漏：`gen-plugin-packages` 新路径已再生、`verify-tool-catalog`/`verify-config-catalog` 已同步、base/cli 依赖已补并更新 lockfile、`verify-preset-copy` 契约文件路径已更新、README 双语 i18n 记录已重录。
- 业务逻辑断点：修复 `@qilin-agent/plugin-market/tools` 行在未启用按需组合包时导致 `coding` preset 无法组合的问题（base/cli 声明依赖）；保留 QiLin 合并态与既有标准/编码切换、自定义 preset 复制流程；analytics 仅上报现存内置 preset。
