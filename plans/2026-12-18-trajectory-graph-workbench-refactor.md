# 轨迹图重构：全宽信息流工作台计划

日期：2026-12-18。基线：`v3.1.13-rc.3`+5。

## 1. 问题（来自截图与源码）

- 布局在 `trajectory-graph-layout.ts` 把宽度硬限制在 720px，并在 2652px 宽的窗口里居中一张 720px 的竖向细长图，左右大量留白；节点仅 30px 高、10px 字号，信息密度和可读性都低。
- 选中节点后详情全部追加在画布下方（`.inspector` 挤压画布高度），右侧整列空间闲置；详情是单一 `·` 拼接行，难以扫读。
- 节点没有时刻、耗时；边没有交接延迟；没有按真实时间排布的总览。回放只有小圆点飞行及节点变暗，看不到"谁在何时交给谁"。
- 既有功能必须保留：三泳道、回合带、5 类边、边类型图例固定/悬停、搜索定位、跟随最新、暂停流动、缩放/拖拽、回放及速度、台账入口、节点键盘选择、附件缩略图与灯箱、Markdown 助手正文、工具参数/结果、View 焦点请求。

## 2. 解决方案总览

把它重构成一个**全宽、可扫读、带时序的三栏工作台**：顶部命令条 + 图例搜索行 + 记录时序总览条 + 主区分栏（画布 | 固定右侧详情栏）。

### 2.1 画布铺满可用宽度
- 布局宽度上限从 720 提高到 2400；画布宽度由 ResizeObserver 实测并直接传入布局，泳道中心按可用宽度铺开，节点宽度随宽度增长（半速），不再在宽屏中间挤成一条窄柱。
- 画布加三列泳道底纹与贯穿式虚线轨道，回合带、节点、边保持原有语义色。
- 画布列为 `flex:1; min-width:0`，右侧详情栏固定 360–400px（`container-type` 响应式：面板总宽 < 980px 时详情栏改为画布下方抽屉）。

### 2.2 右侧常驻详情栏（不再占用画布下方）
- 主区为 `.workspace`（stage + aside）。选中节点时 aside 展示既有详情（类型/泳道/状态/实时点、元信息、附件、工具参数/结果、Markdown/纯文本正文），并新增：
  - 头部上一条/下一条记录按钮与 `序号 / 总数` 位置；
  - 元信息行保持原有字段（时钟、耗时、模型、TTFT、吞吐、重试、提示词变化、累计令牌、被替换条数）；
  - **信息流**分区：入边（来源 kind/名称 + 交接延迟）与出边（去向 kind/名称 + 交接延迟），每一项可点击跳转到对端节点；
  - 详情栏独立滚动，不再压缩画布高度。
- 未选中时 aside 显示引导（"点击节点查看参数与结果"）与实时说明，画布与详情栏始终并排，选中不触发布局跳变。

### 2.3 时序总览条（Time rail）
- 画布上方增加一条按真实时间排布的总览：
  - 时间归一化取自已记录时间（`time > 0`）的节点最小值到最大值；
  - 每条带耗时的记录画为从开始时刻起延伸的色条（按耗时占比，最小可见宽度），无耗时记录画为时刻刻度；颜色按 lane（输入灰、模型蓝、工具绿）；
  - 左侧/刻度显示起止时钟与总历时；选中标记高亮并带脉冲；
  - 点击任意标记：选中该节点、居中画布、暂停当前回放并把回放游标移到该记录。

### 2.4 节点与边的时序信息
- 每个节点芯片两行：主标签 +（时刻 [· 耗时]）｜（badge 右对齐）。继续用 ellipsize 保证不溢出；附件计数胶囊仍在右上角，标签宽度为其让位。
- 每条边计算交接延迟 `target.time − (source.time + source.durationMs ?? 0)`（负值取 0，任一时刻缺失则不显示），在中点绘制圆角延迟标签（如 `+500 ms`、`+1.4 s`）；边仍保留原有箭头、动画、选中/悬停/固定高亮。
- 工具栏新增"时序标注"开关（`aria-pressed`，默认开启）控制延迟标签显示；回放时未到达节点的标签同步变暗/隐藏。
- 画布/时间轴/详情共用同一选择状态：点节点、点时间轴标记、点信息流对端、上一条/下一条、搜索跳转、View 焦点请求全部联动。

### 2.5 视觉与可访问性
- 节点主标签 11.5px/600、副行 9px；选中节点有更清楚的描边；边延迟标签 9px 高原点胶囊。
- 新增按钮全部带本地化 `aria-label`/`title`；时间轴每个标记为 `<button>` 带 `aria-label` 与 `aria-pressed`；详情栏 `<aside aria-label>`。
- 仅用语义 token；减少动效时关闭新增动画；不引入新依赖。

## 3. 数据与纯函数

新文件 `trajectory-flow.ts`（无 React/DOM）：
- `flowSpanOf(nodes)` → `{start,end,span,count}` 或 null（至少一个有效时刻；span 可为 0 时时间轴隐藏）；
- `recordedDurationOf(node)` → 有效耗时（`durationMs > 0` 才有）；
- `handoffMsOf(source,target)` → 交接延迟或 undefined；
- `incomingFlowOf(graph,nodeId)` / `outgoingFlowOf(graph,nodeId)` → `{edge,other,handoffMs?}` 列表（按图边顺序）；
- `nodeOffsetPercent(time, span)` → 0..100 的百分比（用于时间轴定位）。
新文件 `trajectory-format.ts`：`clockLabel`、`durationLabel`、`offsetLabel`（+500 ms / +1.4 s / +0 ms）。
`trajectory-graph-layout.ts`：`WIDTH_MAX` 2400；`LaidOutGraphEdge` 增加 `labelX/labelY`（三次曲线 t=0.5 点）。

## 4. 文件清单

- 新增：`src/client/trajectory-flow.ts`、`src/client/trajectory-format.ts`、`src/client/TrajectoryTimeRail.tsx`、`src/client/TrajectoryTimeRail.module.css`
- 修改：`src/client/TrajectoryGraphView.tsx`、`TrajectoryGraphView.module.css`、`trajectory-graph-layout.ts`、`locales.ts`（中英）、README 中英
- 测试：新增 `trajectory-flow.client.spec.ts`、`trajectory-time-rail.client.spec.tsx`；更新 `trajectory-graph-layout.client.spec.ts`、`trajectory-graph-view.client.spec.tsx`；必要时更新 `views.client.spec.tsx`
- Web e2e：新增/扩展 `apps/web/tests/agent-team-pulse.e2e.ts` 或独立 `trajectory-workbench.e2e.ts`，在真实会话上验证全宽布局、右侧详情栏、延迟标签、时间轴点击与回放。优先独立 seeded e2e，截图复核。

## 5. 验证

- 包内测试全部通过、新增文件覆盖率 100%、oxlint 0 错误、tsc、build。
- Web e2e + 截图：宽窗画布铺满、右侧详情、时间轴与延迟标签可读；窄窗详情回到下方；现有 Chat/其它视图不受影响。
- i18n 配对（zh/en 键集一致）、ui-trajectory README 翻译配对、CSS token 门禁。

## 6. 执行记录

- 新增 `trajectory-flow.ts`（flowSpanOf、recordedDurationOf、handoffMsOf、incomingFlowOf、outgoingFlowOf、nodeOffsetPercent）与 `trajectory-format.ts`（clockLabel、durationLabel、offsetLabel）。
- 新增 `TrajectoryTimeRail.tsx` / `.module.css`：画布上方全宽时序总览，按真实时刻放置每条已计时记录、按耗时画泳道色条、标注起止时钟与总历时、点击标记选中并居中记录（回放中暂停并移动游标）。
- `trajectory-graph-layout.ts`：宽度上限 720 → 2400；每条边增加三次曲线 t=0.5 的中点 `labelX/labelY` 供延迟胶囊定位；原有默认几何与路径公式保持不变。
- `TrajectoryGraphView.tsx`：
  - 布局改为 `workspace = stage（画布列）| inspector（右侧）`；未选中节点时画布铺满整列并把提示做成画布底部的浮动胶囊（不占列宽）；选中节点后右侧检查器出现并把画布收窄；检查器独立滚动，不再挤占画布高度。
  - 节点芯片两行：主标签 + 时刻/耗时（左）与 badge（右，缩略长度按宽度分配）；保留附件计数胶囊并为其让位。
  - 每条边在中点绘制交接延迟胶囊（`data-edge-latency`、`data-handoff-ms`）；工具栏新增 Δt 按钮（`aria-pressed`，默认开启）控制显示；选中/悬停/固定边类型时胶囊同步高亮；回放未到达的边不显示胶囊。
  - 选中节点时所有相连边高亮；检查器头部有上一条/下一条与 `位置 / 总数`；新增「信息流」分区列出出/入边、对端和交接延迟，点击选中对端；新增居中到节点的水平滚动。
  - 三列泳道底纹 + 点状轨道；选中节点、相连边与轨道的视觉加强。
- `TrajectoryGraphView.module.css`：工作区两栏、右侧 336–420px 检查器、窄容器（<980px）检查器落到画布下方、节点/边/延迟/信息流样式；`.root` 设置 `position:relative; z-index:1` 让整幅绘制面与控件盖过对话壳的宽度拖拽热区。
- `ui-conversation/src/client/skeleton/ConversationRoot.module.css`：`.viewArea[data-conversation-view='trajectory']` 固定为剩余高度并 `overflow:hidden`，使轨迹图内部滚动而不是把外层 `scrollBody` 撑高（修复提示与检查器底部超出视口）。
- `locales.ts` 中英文新增 18 个键（键集一致，计数以字典实际键数为准）；README 中英同步并重录配对。
- 测试：新增 `trajectory-flow.client.spec.ts`（10 项）、`trajectory-time-rail.client.spec.tsx`（3 项）；更新布局与视图测试（宽屏上限、边中点、节点时间、延迟开关、右侧检查器、信息流跳转、上下条、轨道标记定位）。
- Web e2e：新增 `apps/web/tests/trajectory-workbench.e2e.ts`，用真实录制的多工具会话（`snapshots/session/advanced-toolchain`）验证画布与实测宽度一致且 >800px、画布底部在视口内、提示可见、延迟标签开关、选中后右侧检查器与画布相邻且画布收窄、Flow 链接存在、轨道标记可选、窄视口 1024px 时检查器落到画布下方；截图复核首屏与选中态。

## 7. 验证记录

- `pnpm exec vitest run packages/client/ui-trajectory/tests`：18 files / 339 tests passed。
- `pnpm exec vitest run packages/client/ui-trajectory/tests packages/client/ui-conversation/tests`：60 files / 1007 tests passed。
- `pnpm exec tsx scripts/run-oxlint.ts <changed files>`：0 errors / 0 warnings。
- `tsc -b packages/client/ui-trajectory`、`NODE_OPTIONS=--max-old-space-size=8192 pnpm run build`：通过（463 client artifacts）。
- `pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/trajectory-workbench.e2e.ts`：通过（含宽/窄两档布局）；`agent-team-pulse.e2e.ts` 仍通过，确认之前团队页与隐藏输入框行为未回退。
- `pnpm run verify-client-ui-i18n`、`verify-translation-pairing packages/client/ui-trajectory/README.md packages/client/ui-conversation/README.md`：通过；`verify-css-tokens` 通过；`verify-export-jsdoc` 无 ui-trajectory / ui-conversation 违规（仍余既有其他包 21 处）；`verify-doc-budgets` 仅余既有 `packages/README.md` 超词数。
- 覆盖率说明：仓库 `vitest.config.ts` 将 `packages/client/ui-trajectory/src/*` 排除在全局覆盖率门之外，本次新增纯函数与组件均由新增/扩展单测覆盖，无兜底放宽。

## 8. 已知边界

- 没有记录时刻的节点不进入时序总览；所有记录同一时刻（span 为 0）时隐藏总览条；无耗时记录的耗时条为时刻点。
- 交接延迟仅对两端都有正时间戳的边显示，负间隔按 0 计；同一时刻批量到达的种子会话会显示大量 `+0 ms / +1 ms`，属于真实记录而非合成值。
- 轨迹图自身是可拖拽的真实工作台表面，盖住对话壳的宽度拖拽热区；Chat 页的宽度拖拽仍按原样工作。
- 仍是窗口化 400 条（`RENDER_LIMIT`）；虚拟化渲染与全量布局未在本次范围内。
