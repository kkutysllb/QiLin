# 侧边栏工作区首屏数量与菜单项对齐计划

日期：2026-12-16
目标版本：本地上游 `deepseek-harness` 0.3.0-rc.2（master）。
用户目标：侧边栏工作区默认展示数量由 8 调整为 10；工作区菜单和会话菜单项与 DSH 最新版对齐。

## 现状与差异

- 默认首屏：QiLin `WORKSPACE_FIRST_PAGE = 8`；新要求为 10（DSH 当前已取消工作区首屏折叠，但保留 QiLin 现有 "更多/收起" 机制并调整默认值为 10）。
- 工作区菜单：QiLin 仅提供 重命名 / 删除工作区，缺少 DSH 最新的 归档所有会话，以及在工作区上的「在访达中显示」（QiLin 原先把 Finder 显示放在会话菜单）。
- 会话菜单：QiLin 提供 置顶/取消置顶、重命名、分叉会话、归档会话、复制 Session ID；缺少 DSH 最新的 标为已读/标为未读、取消归档，且未对归档会话隐藏置顶/已读项，复制 ID 位于归档之后。
- 会话头部：QiLin 没有 DSH 最新的头部 More 菜单（复制 Session ID）。
- 共享右键菜单由 `ctx.contextMenus` 提供，QiLin 行内省略号仍使用旧本地 `Menu`，两条路径各自维护；本次将两者菜单项同步，并让本地省略号与共享菜单呈现同一组操作与顺序。

## 施工分解

1. **首屏数量**：`WorkspaceBrowser` 的 `WORKSPACE_FIRST_PAGE` 8→10；更新首屏/更多测试及 README 中英文数量。
2. **共享菜单贡献**：重写 `ui-workspace` 的 `registerWorkspaceMenus`：
   - Session：置顶/取消置顶（归档时隐藏）100、重命名 200、标为已读/未读 250（读 `uiSession.sessionStatus`，归档时隐藏，未同步时禁用）、分叉 300、复制 Session ID 450（separatorBefore）、归档/取消归档 600（归档时切换为取消归档，保留 `afterContent`）。
   - Workspace：重命名 100、归档所有会话 250（所有成员已归档时禁用）、删除工作区 300（danger + separatorBefore）；由 `ui-open-in-app` 提供「在访达中显示」200。
   - SessionHeader：提供「复制 Session ID」菜单贡献。
3. **会话头部按钮**：在 `ui-workspace` 增加会话头部 More 触发按钮，注册到 `conversation.session.header.utilities`，打开共享 SessionHeader 菜单。
4. **open-in-app**：把 Finder/文件夹显示动作从 `session` 目标移到 `workspace` 目标，保持 `open-in-app.workspace` order 200；适配其测试与依赖。
5. **行内省略号与右键对齐**：更新 `Rows` 的本地工作区/会话菜单项、顺序、图标、禁用、归档/未读状态与回调，使 “...” 菜单与共享右键菜单显示同一组 DSH 最新菜单项；工作区 “...” 增加「归档所有会话」，会话 “...” 增加「标为已读/未读」「取消归档」，归档会话隐藏置顶/已读，复制 ID 移到归档前。
6. **动作实现**：`markSession` 走现有 `uiSession.sessionStatus.mark` 并把失败以共享菜单提示反馈；`unarchiveSession` 走现有 `uiWorkspace.unarchiveSession`；`archiveAllSessions` 逐一归档工作区中未归档成员并反馈成功/部分成功/失败，跳过无未归档成员的情况。
7. **类型修复**：为 `ui-session` 补充 `UiSessionService extends UiSession` 并按上游方式声明 `sessionStatus`，以便正确访问 `ctx.uiSession.sessionStatus` 且可被 Typert 目录生成器分析。
8. **验证**：相关聚焦测试；类型检查/构建；目录/图谱/依赖与文档门禁；提交推送。

## 验收标准

- 默认首屏显示最近使用的 10 个工作区，超出才出现「更多 N 个工作区」，折叠展开/收起行为保持。
- 工作区菜单：重命名、在访达中显示（共享菜单）、归档所有会话、删除工作区；全部已归档时归档所有会话禁用。
- 会话菜单：置顶/取消置顶、重命名、标为已读/未读、分叉会话、复制 Session ID、归档/取消归档；归档会话隐藏置顶/已读，提供取消归档。
- 会话头部提供 More 菜单，可复制 Session ID。
- 行内 “...” 与右键共享菜单呈现同一组操作与顺序；动作实际调用现有 Host/Client 接口并反馈结果。

## 边界

- 上游已取消工作区首屏折叠；本任务按用户明确要求保留 QiLin 的折叠机制并把默认数量改为 10。
- 「归档所有会话」在 QiLin 现有 Workspace Remote 尚未提供 batch 接口与停止运行中工作确认的约束下，按成员逐个归档：空闲成员成功、运行中被 Host 拒绝的成员保留并给出部分成功/失败提示；不新增停止并归档的 Host API。
- 不移植上游完全重构的 workspace 浏览器、contextMenu.button 工厂与 8 语言全量文案；菜单行为通过现有共享 contextMenus 注册与行内菜单适配实现。

## 执行结果

- `WorkspaceBrowser` 的 `WORKSPACE_FIRST_PAGE` 改为 10，首屏/更多/折叠状态测试和 README 中英文同步为 10。
- 共享 `contextMenus` 贡献更新：工作区 重命名 → 在访达中显示（由 `ui-open-in-app` 在工作区目标上提供，order 200）→ 归档所有会话 → 删除工作区；Session 置顶/取消置顶 → 重命名 → 标为已读/未读 → 分叉 → 复制 Session ID → 归档/取消归档；并新增 SessionHeader 的「复制 Session ID」。
- `ui-open-in-app` 的 Finder/文件夹显示动作从 Session 菜单移至 Workspace 菜单；新增 `@qilin-agent/client-ui-workspace` 类型依赖并同步快照与测试。
- 会话头部新增 More 按钮（`conversation.session.header.utilities`，order 100），打开共享 SessionHeader 菜单。
- 行内 “...” 菜单同步为相同菜单项、顺序与图标：工作区增加「归档所有会话」（全部已归档时禁用）；会话增加「标为已读/未读」「取消归档」、归档会话隐藏置顶/已读，复制 ID 位于归档之前；置顶/重命名/已读状态/归档取消归档/复制动作与共享菜单共用实现回调。
- `ui-session` 新增 `UiSessionService extends UiSession`；`ui-session-status` 按上游方式合并 `sessionStatus`；Typert 客户端目录可重新生成。
- 验证：`ui-workspace`、`ui-open-in-app`、`ui-session-status`、`ui-session` 聚焦测试 30 文件 / 453 用例通过；`tsc -b tsconfig.host.json` 通过；`pnpm run build` 通过；`pnpm install --frozen-lockfile --ignore-scripts` 通过；Markdown 链接、翻译配对、文档标准、目录/图谱/依赖目录/导出 JSDoc/type-equiv/doc-refs 等门禁通过。
