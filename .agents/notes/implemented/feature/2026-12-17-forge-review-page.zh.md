# Agent Note：代码评审页进入会话面板与左侧栏

Status: implemented

[English](2026-12-17-forge-review-page.md) | 中文

## Problem

变更请求与工作树组合包合并、会话面板界面移植完成之后，QiLin 仍缺少 DSH 的代码评审入口：启用组合包时左侧栏看不到导航行，也没有评审页。forge 客户端包停留在 2026-11-16 的 `client-ui-forge` 快照，缺少评审页、它的数据流、对话聊天页签、评审标签页类型，以及更新后的变更视图、变更请求卡片和主机设置。左侧栏也没有位置显示待用户评审的变更请求数量。

## Decision

把 `experimental/client-ui-forge` 对齐到带代码评审页的 DSH 版本，并保留 QiLin 独有扩展：

- **宿主**。同步宿主文件（`index.ts`、`panel.ts`、`states.ts`、`worktree.ts`、`parse.ts`、`review-cache.ts`、`types.ts`）并新增 `viewer-lists.ts`、`local-write.ts`、`restore.ts` 与 `branch-name.ts`。新的 `review*` Remote 以 URL 寻址变更请求、不需要 Session；页面列表与计数只在有读者订阅时读取。保留 QiLin 的 `git-workspace.ts` Remote（快照、分支、提交、推送、比较、GitHub CLI）及其配置（`ghCommand`、`ghTimeoutMs`）。
- **客户端**。同步 `src/client/**`，含 `review-page/`（列表、详情、状态、活动、聊天、导航计数、store）、`ReviewTab.tsx`、`review-address.ts`、更新后的 `ChangesTab.tsx`、`ChangeRequestCard.tsx`、`ChangeRequestOverview.tsx`、`HostSettings.tsx`、`WorktreeNameDialog.tsx` 与 `Forge.module.css` 样式表。主机设置行只保留 GitHub，因为 QiLin 没有 GitLab 提供方。
- **左侧栏**。`ui-sidebar` 新增 `sidebar.panellist.trailing` list 槽位、`sidebar.panel.trailing` Component Factory 以及行尾渲染与样式。未声明分区的行仍归入「扩展」分组，因此代码评审入口出现在该分组下，与其他插件面板并列。
- **客户端原语**。新增 `MarqueeText`/`useHoverMarquee`、`IconEyeOutlineRegular` 与 `IconFilesDiffOutlineRegular`；`Menu` 增加 `search`、`submenuBackLabel` 与子菜单选中行；`HoverCard` 增加 `side`/`gap`/`surface`；`Modal` 增加 `tone="warning"`。主题补齐其样式表引用的 `--qilin-alias-card-fill*` 与 `--qilin-alias-hovercard-*` 令牌（及对应 `--dsw-*` 兼容别名）。
- **QiLin 对话适配**。QiLin 的 `ui-conversation` 尚未提供嵌入对话内容的 Workspace 选择处理函数与 `headline` 输入，因此评审聊天页签去掉 `connectWorkspace`/`workspaceFailed`/`moveTo` 与 `headline` owner prop；对话仍从名称匹配或最近更新的 Workspace 启动，并嵌入共享的 Chat 视图。挂载也不再监听 QiLin 工作区插件未发出的工作区批量归档事件；单 Session 归档提示仍保留其工作树清理行为。
- **测试**。移植 DSH 的 forge 测试（76 个文件、1819 个用例），保留 QiLin 的 `git-workspace.host.spec.ts`；按 QiLin 测试夹具（`plainSession` 为异步）、上述对话契约与仓库里的夹具提供方调整断言。

## Alternatives considered

**在旧变更视图上自行实现 QiLin 版评审页。** 复制代码更少，但前一次对齐刚确立合并形态，评审界面会立刻分叉；旧的 `ChangesTab`/`ChangeRequestCard` 也缺少评审页读取的状态控件、评审状态、检查行与工作树命名。

**保留旧 forge 客户端，只加一个导航行。** 评审页需要并不存在的宿主数据流与按 URL 寻址的读写 Remote 方法；只做入口无法真正打开或展示变更请求。

## Consequences

- forge 客户端与宿主现在与本版本的 DSH 实现一致；`review*` Remote 面与 `viewer-lists` 可供其他插件使用，类型链接基线问题解决后目录生成器应会列出它们。
- 左侧栏显示待评审变更请求的数量徽章，为此新增了行尾座位；`ui-primitives` 增加了导出，因此必须随变更后的 bundle 重建外壳的静态模块表。
- QiLin 的嵌入评审对话在聊天页签内没有 Workspace 选择器，并沿用默认的 hero 标题；在 `ui-conversation` 携带上游的处理函数与标题输入之前，此处切换 Workspace 暂缓。
- `ui-theme` 的部分样式门控失败（圆角、中性 1px 边框、focus-ring 令牌、未解析令牌）与类型链接目录检查是本次变更之外的既有仓库基线问题。

## Verification

- `pnpm vitest run packages/experimental/client-ui-forge/tests`——76 个文件、1819 个测试通过。
- `pnpm vitest run packages/client/ui-sidebar/tests packages/client/ui-primitives/tests`——通过；图标计数测试现覆盖 108 个字形（216 个图标导出）。
- `tsc -b tsconfig.host.json` 与 `tsc -b tsconfig.client.json`——无错误。
- `pnpm run gen-client-catalog`、`pnpm run verify-client-catalog`、`pnpm run verify-client-ui-i18n`——干净。
