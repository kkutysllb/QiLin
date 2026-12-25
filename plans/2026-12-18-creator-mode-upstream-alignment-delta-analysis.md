# 创造模式并入编码模式后的上游对齐与文档清理差异分析

日期：2026-12-18
QiLin 基线：`main` `v3.1.13-rc.3`（3.1.13-rc.3 预览版发布后，工作树干净）。
上游取材：`/Users/libing/kk_Projects/deepseek-harness` 的 `dsh-v0.3.0-rc.4` / `master` `9e7a095561`：`packages/bundle/web-app/presets/cordis.patch.yml`（Creator/Creator 模式）、`standard.patch.yml`、`packages/preset/agent-preset/skills/{dsh-doc,dsh-upgrade-plugin}`、`packages/extensions/tool-cordis/src/index.ts`、`packages/client/ui-agent-preset/README.md` 与 `src/client/index.ts`。

## 1. 现状硬事实

- QiLin 当前随仓库交付的 preset 只有 `standard`（普通模式，默认）与 `coding`（编码模式，order 2），没有独立的 `creator`/`cordis` preset。
- 历史：`qilin-v3.1.4-rc.1`+4（2026-10-11）把原 `cordis`（创造模式）preset 的运行时创作能力并入 `ptc` 并删除 `standard`/`cordis`；`v3.1.6-rc.2`+133（2026-10-18）恢复 `standard` 并命名两者；`v3.1.11`+75（2026-11-14）将 `ptc` 改名 `coding`，仅保留 `ptc → coding` 只读别名。
- 客户端创造入口（设置页「让 Agent 起草自定义预设」、插件页「让 Agent 创建插件」）都 staging `SHIPPED_PRESET_ID = 'coding'`（`packages/client/ui-agent-preset/src/client/shipped-preset.ts`、`index.ts`）。
- 旧 `coding/skills/` 携带三份旧创造技能：`cordis-plugin-development`、`cordis-composition-reference`、`editing-cordis-compositions`（19 个文件）；`gen-plugin-packages.ts` 把包清单生成到 `cordis-composition-reference/references/packages.md`。
- `tool-kylin` 仍在使用旧版行为：注册名为 `tool:cordis` 的 system prompt 引导段、缺少 Agent 时抛普通 `Error`；上游 rc.4 `tool-cordis` 已移除 system prompt 段，使用 `ToolContextUnavailableError`，并在工具定义上声明 `host: 'independent'`。
- 上游 rc.4 Creator（`cordis` preset）的人员设定：`You are a coding agent powered by the {{model}} model. You help the user customize DeepSeek Harness itself.`；插件实现/授权规则放在按需加载的 `dsh-doc` 技能；`skill-filesystem.customSkillDirs` 指向 `@deepseek-ai/dsh-agent-preset` 包自带的 `skills/`（`dsh-doc` + `dsh-upgrade-plugin`）；`tool-skill` 配置 `excludedSkills: [official-plugins, personalized-pages]`；`tool-plugin-manager` 与 `tool-plugin-market` 都按 `profileContext` 条件启用。
- 上游 rc.4 `dsh-doc` 技能共 45 个文件（`SKILL.md` + 17 份 references + 27 个模板文件/多语言资源），是旧三技能的超集，并新增 `locate-docs`、`compositions`（新声明式 preset 架构）、`configuration`、`dsh-version`、`plugin-details`、`artwork`、`tool-design`、`upgrading`、`user-actions` 与更完整的验证/实践指引。
- 文档残留：`ui-workspace` README 双语仍称预设包括「创造模式」；`product-analytics` README 双语列出 `creator`/`minimal`；`ui-agent-preset` README 双语仍写自指 `cordis` preset 与 Creator 命名；`plugin-manager`/`tool-kylin`/`extensions`/`plugin-market-bundle`/`ui-entry-customization` README 与 `docs/user/develop/practice/dynamic-kylin` 双语、`standard/agent.cordis.yml` 注释、`shipped-preset.ts` 注释（「only one preset」）也仍是旧词。`packages/client/ui-agent-preset/src/client/analytics.ts` 仍映射已不存在的 `@qilin-agent/kylin → creator` 与 `minimal`，`product-analytics` 的 `AnalyticsPreset` 联合仍含 `creator`/`minimal`。

## 2. 适配差异与取舍

- **不迁移到上游声明式 preset 架构**：QiLin 使用目录式 `agent-presets`（`agent.cordis.yml` + `preset.yml`）、`ui-agent-preset` 的复制式管理；上游 `agent-preset` + 声明式 patch 属于架构级迁移，不在本次「创造模式对齐」范围。技能文档中的 `compositions` 参考将按 QiLin 目录式 preset 架构重写，而不是照搬上游声明式格式。
- **技能命名**：上游 `dsh-doc` 在 QiLin 需去 DSH 品牌；但 QiLin 仓库已有 `.agents/skills/qilin-doc`（文档工程开发技能），且项目根 rank 200 会覆盖 custom rank 300，若产品技能也叫 `qilin-doc` 会在源码仓库中失效。故产品技能命名为 `qilin-harness-doc`，升级技能命名为 `qilin-upgrade-plugin`；同时删除旧的三份 `cordis-*` 技能，避免两份重叠指引。
- **文档内容按 QiLin 实际能力适配**：QiLin 不提供 `DSH_INSTALL_DIR`/`DSH_PROFILE`/`DSH_NODE_EXECUTABLE` 等环境变量与 `dsh --dump-config` 命令；兼容性检查只读 `peerDependencies` 中 `@qilin-agent/*` 运行时 peer（vendored `kylin`、`schemastery`、`cosmokit`、`node-addon-system`、`kylin-plugin-*` 除外），不识别 `engines.dsh`；`docs/upgrade-guide` 没有生成的 `README.md` 索引。因此 `locate-docs`、`version`、`plugin-development`、`upgrading`、`compositions` 按 QiLin 事实重写，其余参考按 QiLin 品牌/包名/令牌替换并保留上游新增内容（细节页、图标、UX 复核、tool-design 等）。
- **不引入 QiLin 不存在的配置项**：上游 Creator 的 `tool-skill.excludedSkills: [official-plugins, personalized-pages]` 排除的是上游随附技能，QiLin 的 skills 包不含这两个名字，故不强行加入；`tool-plugin-market` 在 QiLin 已有 `@qilin-agent/plugin-market/tools` 且按 `pluginContext` 条件启用，补入 `coding` preset 与上游一致。
- **`tool-kylin` 不添加 `host: 'independent'`**：QiLin `ToolDefinition` 没有该字段（上游工具呈现层特有）；其余行为对齐：移除 system prompt 引导段、改用 `ToolContextUnavailableError`，引导说明由 `qilin-harness-doc` 技能承担。
- **保留 QiLin 合并态**：`coding` preset 继续保留 `tool-presentation mode: coding`、`run_code`、`tool-office-read`/`tool-document`、`tool-subagent-*` continuable 等编码模式能力；只替换创造模式的 persona/技能/插件市场工具并补齐上游最新引导，不重新拆出独立 Creator preset。
- **品牌**：所有面向模型的技能文案统一 QiLin 名称与包名，不出现 DeepSeek Harness/dsh-doc 字样（除说明 DSH 兼容的既有段落外）。

## 3. 受影响面

- `packages/preset/agent-presets/presets/coding/{preset.yml? 不改名, agent.cordis.yml, skills/**}`；`packages/preset/agent-presets/tests/{skills,shipped-root}.spec.ts`；`scripts/gen-plugin-packages.ts` + `packages/preset/agent-presets/presets/coding/skills/qilin-harness-doc/references/packages.md`。
- `packages/extensions/tool-kylin/src/{index.ts,prompt.ts}`、测试、README 双语、`docs/tool-catalog`（如生成）。
- `packages/experimental/plugin-market-bundle/{cordis.patch.yml,README*}`, `packages/boot/plugin-manager/README*`, `packages/extensions/README*`, `packages/client/ui-entry-customization/README*`, `packages/client/ui-agent-preset/README*` + `src/client/{analytics.ts,shipped-preset.ts}` + tests, `packages/client/ui-workspace/README*`, `packages/api/product-analytics/{README*,src/events.ts}`, `packages/preset/agent-presets/presets/standard/agent.cordis.yml` 注释, `docs/user/develop/practice/dynamic-kylin*`。
- 使用 `coding` preset 的录制会话快照（至少 `snapshots/web/ptc-round`、`snapshots/session/cordis-inspect-jsdoc`）会因 persona/system prompt/技能目录变化需要刷新与复核。
