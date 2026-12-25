# 轨迹图 / 上下文 / 智能体团队页隐藏输入框计划

日期：2026-12-18。基线：`v3.1.13-rc.3`+4。

## 需求

轨迹图（trajectory）、上下文（context）、智能体团队（agent-team）三个对话 View 标签页不应再显示底部输入框；Chat 标签及嵌入侧栏聊天保持原样。

## 方案

- 对话壳 `DefaultConversationViews` 在视图容器上写入 `data-conversation-view={viewId}`。
- `ConversationRoot.module.css` 在滚动容器内以 `:has()` 匹配非 `chat` 的视图并隐藏 `.composerSeat`（`display: none`）：输入框仍挂载以保留草稿，但从布局、焦点顺序与无障碍树中移除。
- 嵌入宿主（侧栏聊天、review chat）使用固定 Chat 视图，不渲染该视图容器，不受影响。
- 补充样式单测与 Web e2e 断言：Chat 可见输入框；Trajectory / Context / Agent Team 不可见；切回 Chat 恢复可见。

## 验证

- `packages/client/ui-conversation/tests` 与 `apps/web/tests/agent-team-pulse.e2e.ts`。
- oxlint、tsc、build、i18n/css 门禁。

## 执行记录

- `DefaultConversationViews.tsx`：视图容器新增 `data-conversation-view={viewId}`。
- `ConversationRoot.module.css`：新增 `.scrollBody:has(.viewArea[data-conversation-view]:not([data-conversation-view='chat'])) .composerSeat { display: none; }`。输入框仍挂载（草稿保留），但退出布局、焦点顺序与无障碍树；Chat 与嵌入式宿主（不渲染视图标记）保持输入框。
- `composer-seat-styles.client.spec.ts`：断言隐藏规则只作用于非 Chat 视图，裸 `.composerSeat` 规则没有 `display: none`。
- `agent-team-pulse.e2e.ts`：真实 Web 应用里验证 Chat 输入框可见 → 依次打开 Context、Trajectory graph、Agent Team 三个标签均不可见 → 切回 Chat 恢复可见；其余团队页断言不变。
- `ui-conversation` 中英文 README 说明该行为并重录 `README.i18n.yaml`。

## 验证记录

- `pnpm exec vitest run packages/client/ui-conversation/tests`：42 files / 668 tests passed。
- `pnpm exec vitest run packages/client/ui-trajectory/tests packages/client/ui-context/tests packages/client/ui-agent-team/tests`：32 files / 543 tests passed。
- `NODE_OPTIONS=--max-old-space-size=8192 pnpm run build`、`tsc -b packages/client/ui-conversation`、`tsc -b tsconfig.client.json`：通过。
- 改动文件 oxlint：0 errors / 0 warnings（包内 `slots.ts`、`file-intake.client.spec.ts` 两处为已有的无关 lint 报错）。
- `pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/agent-team-pulse.e2e.ts`：通过；截图确认智能体团队页底部不再被输入框遮挡。
- `pnpm run verify-translation-pairing packages/client/ui-conversation/README.md`：通过；`verify-doc-budgets` 仅剩既有 `packages/README.md` 超词数问题。
