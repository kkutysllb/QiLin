# 插件详情页 DSH/QiLin 双引擎适配说明计划

日期：2026-12-18
基线：`main` `v3.1.13-rc.2`+10。

## 1. 需求

用户要求：在插件管理页的插件详情页面（如实验性插件「时间线」详情）末尾，为所有内置插件和实验性插件的详情页面增加「DSH/QiLin 双引擎适配」的描述。

## 2. 现状与范围

- 插件管理主页面（`packages/client/ui-plugin-manager/src/client/PluginManagerPage.tsx`）有两类详情：
  - `ItemDetail`：内置分组里的官方配置页（Shell/Agent Loop/Subagent/Web search 等）；
  - `PackageDetail`：组合包详情（内置可选组合包、实验性组合包含「更多」、第三方组合包共用一个组件）。
- 详情区统一在 `.detailSections` 中按顺序渲染文档、配置、版本、行、来源与 `plugins.detail.section` 贡献区。
- 目标：在 `ItemDetail` 末尾和 `PackageDetail` 末尾（所有贡献区之后）追加通用说明区，仅在当前页签为 `builtin` 或 `experimental` 时显示；第三方组合包、贡献页签（连接器）与行详情不显示。
- 文案走 `ui-plugin-manager` 的 zh/en 字典，新增 `engineAdaptationTitle`（「DSH/QiLin 双引擎适配」/「DSH/QiLin dual-engine adaptation」）与 `engineAdaptationDescription`；沿用 `.detailSection`、`.sectionTitle`、`.detailDesc` 现有样式，页面布局/其余内容不变。

## 3. 改动清单

- `locales.ts`：zh/en 增加两项文案并保持 `Record<PluginManagerLocaleKey, string>` 类型约束。
- `PluginManagerPage.tsx`：新增 `EngineAdaptationSection`；`ItemDetail` 末尾固定渲染；`PackageDetail` 增加 `showEngineAdaptation` 属性并在父级按 `ownTab === 'builtin' || ownTab === 'experimental'` 计算；渲染位置在 `plugins.detail.section` 之后。
- 单测：`tests/components.client.spec.tsx` 覆盖内置配置项、内置组合包、实验性组合包显示且在末尾；第三方组合包不显示。
- 浏览器用例：`plugin-manager.e2e.ts` 覆盖中文下内置/实验性/第三方详情页的显示与隐藏（含实验性「自动授权审查」详情）。
- 文档：`ui-plugin-manager/README.md` 与 `README.zh.md` 说明该通用结尾说明；更新翻译配对记录。

## 4. 验证

- `tsc -b tsconfig.host.json` / `tsconfig.client.json`、变更文件 oxlint、受影响单测、`pnpm run build`。
- `plugin-manager.e2e.ts` 浏览器用例与相关 golden；必要时刷新。
- `verify-client-ui-i18n`、`verify-client-catalog`、`verify-package-meta`、`verify-remote-assembly`、`verify-typert-face-dependencies`、`verify-source-artifacts`、`verify-default-product-isolation`、翻译配对与 `git diff --check`。

## 5. 执行状态

- 待开始。

## 6. 执行结果与审计

- 文案：`ui-plugin-manager` 的 zh/en 字典新增 `engineAdaptationTitle`（「DSH/QiLin 双引擎适配」/「DSH/QiLin dual-engine adaptation」）与 `engineAdaptationDescription`（「本插件已完成 DSH 与 QiLin 双引擎适配，可在两套引擎环境中加载并正常运行。」及英文对应）。
- 渲染：新增 `EngineAdaptationSection`，使用现有 `.detailSection`/`.sectionTitle`/`.detailDesc` 样式并带 `data-plugin-engine-adaptation` 标记；`ItemDetail` 固定追加在所有贡献区之后；`PackageDetail` 由父级传入 `showEngineAdaptation={ownTab === 'builtin' || ownTab === 'experimental'}`，同样追加在 `plugins.detail.section` 之后；第三方组合包、连接器贡献页签与行详情不显示。
- 测试：组件测试覆盖内置配置项、内置组合包、实验性组合包显示且位于详情末尾、第三方不显示；`plugin-manager.e2e.ts` 新增浏览器场景覆盖内置配置项、内置组合包、实验性「自动授权审查」显示及第三方详情不显示，`plugin-manager.e2e.ts` 8/8 通过。
- 六维审计：死代码无（新组件有明确条件与测试）；复用 `.detailSection` 样式无冗余；无新增数据/权限/网络面；所有内置与实验性详情路径均接入；文案全部走 locale 字典并通过 i18n 门禁；末尾位置条件验证通过。
- 文档：`ui-plugin-manager` README 双语说明该通用详情页结尾说明，翻译配对已重录并通过。
- 验证：`tsc -b` host/client 通过；变更文件 oxlint 0 错；`pnpm run build` 通过（461 client artifacts）；`ui-plugin-manager` 11 文件 / 342 测试通过；`verify-client-ui-i18n`、`verify-client-catalog`、`verify-package-meta`、`verify-package-readme-model-experience`、翻译配对与 `git diff --check` 通过。
