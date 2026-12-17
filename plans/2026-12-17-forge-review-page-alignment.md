# forge 代码评审页与客户端对齐（dsh 0.3.0-rc.3）

日期：2026-12-17
范围：`packages/experimental/client-ui-forge` 宿主与客户端整体对齐上游 `/Users/libing/kk_Projects/deepseek-harness` 同名包（0.3.0-rc.3）；补齐 `ui-sidebar` 的行尾座位（trailing）与少量 `client-ui-primitives` 缺项。

## 背景

上次对齐只把 forge 的「变更请求与工作树」合并后会话面板环境行与变更请求区搬进了 QiLin，并隐藏了独立的 `tool-worktree` 卡片。DSH 还带有一个启用组合包后在左侧栏「扩展」分组出现的「代码评审」入口：主面板列出当前登录用户的变更请求（待我评审 / 我创建的 / 相关），选中后查看描述、状态（检查、评审、合并）、变更 diff 与活动/会话，并能在右侧栏以 `forge-review` 标签页打开单个变更请求。QiLin 的 `client-ui-forge` 客户端停留在 2026-11-16 的 rc.3 早期快照（84 个文件、约 14k 行），缺少评审页（`review-page/` 16 个文件，4k 行）及其依赖的更新版 ChangesTab、ChangeRequestCard、ChangesLoading、HostStream 等。

## 差距（DSH vs QiLin）

- 客户端缺 `review-page/`、`ReviewTab.tsx`、`review-address.ts`、`ChangesLoading`、`CopyCommandButton`、`forge-copy`、`forge-tools`、`minute-clock`、`overlay-dismiss`、`action-notices`、`ChangeStatus`、`HeadMenu`、`BranchPicker`、`local-writes` 等 36 个文件；已有 40 余个文件为早期版本。
- 宿主缺 `viewer-lists.ts`（评审列表与计数流）、`local-write.ts`、`restore.ts`、`branch-name.ts` 以及 `review*` 系列 Remote、`providerHosts`、`hostReadiness`、`revisit` 等；`panel.ts`、`worktree.ts`、`states.ts`、`parse.ts`、`types.ts`、`review-cache.ts` 为早期实现。
- `ui-sidebar` 缺 `sidebar.panellist.trailing` 槽位与 `sidebar.panel.trailing` 工厂，评审入口无法显示待评审数量徽章；面板行本身已由「未声明 section 的插件行归入扩展」规则落入左侧栏「扩展」分组。
- `ui-primitives` 缺 `IconEyeOutlineRegular`、`IconFilesDiffOutlineRegular`、`LinkIconRegular`、`MarqueeText`、`useHoverMarquee`。

## 对齐方案

1. **计划先行**（本文件）。
2. **ui-sidebar**：按 DSH 增加 `sidebar.panellist.trailing`（inline list，root scope，owner `{ wide, active }`）、`sidebar.panel.trailing` 工厂（root scope）、行按钮上的 `aria-describedby` 与行尾容器/样式；保留 QiLin 现有的 panel icon 渲染方式与「通用 / 扩展」分组逻辑。
3. **ui-primitives**：补齐评审页用到的图标与 marquee 等价实现（QiLin 无运行目标则用简单省略/静态实现，不引入新依赖）。
4. **client-ui-forge 宿主**：整包同步 DSH `src/*.ts`，保留 QiLin 独有的 `git-workspace.ts` 及对应 Remote 方法（`gitSnapshot`、`gitBranches`、`gitCheckout`、`gitCreateBranch`、`gitDeleteBranch`、`gitCommit`、`gitPush`、`gitCompareUrl`、`gitGh*`）。包名与导入按 QiLin 规则重写（`@deepseek-ai/dsh-*` → `@qilin-agent/*`，`cordis` → `@qilin-agent/kylin`，`dsh-session-store` → `session`）。
5. **client-ui-forge 客户端**：整包同步 DSH `src/client/**`（含 `review-page/`、`ReviewTab.tsx`、`review-address.ts`），保留 QiLin 侧已实现的会话面板适配（以 DSH 最新版为准重新落地），统一使用 `Forge.module.css` 与 `--dsw-*` 兼容别名（QiLin `ui-theme` 的 `dsw-compat.css` 已定义），不保留旧 `ForgeTab.module.css`。`mount.ts` 注入 `uiResponsive`、`remoteAccess`、`uiWorkspace` 并注册评审页。
6. **测试**：同步 DSH `tests/` 全量（81 个文件），保留 QiLin 独有 `git-workspace.host.spec.ts`；按需调整因 QiLin API 差异造成的失败，跑定向 vitest、`pnpm run typecheck`、oxlint、`verify-client-ui-i18n`、`gen-client-catalog`/`gen-typert`。
7. **文档与产物**：同步 client-ui-forge README（双英中）并补代码评审页说明；更新 forge-bundle、ui-sidebar、ui-primitives 相关 README；新建 Agent Note；重录 translation sidecar；重建 `client-ui-forge` 与 `ui-sidebar` 的客户端 bundle。菜单行不加 section 声明，自动归入左侧栏「扩展」分组（与 DSH 一致，QiLin 的部署分组表只把引擎面板行归入「通用」）。

## 边界

- 不新增 `forge-gitlab` 包；评审页的 GitLab 支持由宿主通用 `viewer` 能力承载，QiLin 仅注册 GitHub provider。
- 不移植 QiLin 没有的账号栈与 `sandbox-policy-git`。
- 既有 QiLin `git-workspace` Remote 与 `tool-kylin` API 目录保持；同步后重新生成 typert 与 API 目录。

## 验证

- `pnpm vitest run packages/experimental/client-ui-forge packages/client/ui-sidebar packages/client/ui-primitives packages/client/ui-session-panel packages/util/official-bundles`
- `pnpm run typecheck`、`pnpm run verify-client-ui-i18n`、`pnpm run verify-client-catalog`、`pnpm run gen-typert`
- 定向 `oxlint`；`pnpm run verify-translation-pairing`（受影响文件）
- 重建 bundle：`pnpm --filter @qilin-agent/experimental-client-ui-forge bundle`、`pnpm --filter @qilin-agent/client-ui-sidebar bundle`、`pnpm --filter @qilin-agent/client-ui-primitives bundle`（如有）。
