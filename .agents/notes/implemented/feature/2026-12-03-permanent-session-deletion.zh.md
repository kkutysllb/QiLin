# Agent Note: 永久删除会话

Status: implemented

[English](2026-12-03-permanent-session-deletion.md) | 中文

## 问题

用户可以归档会话、移除 Workspace 注册，但两者都不会删除会话已存储的历史。归档把每份日志都留在磁盘上，而移除 Workspace 注册的决策刻意从不触碰会话（[决策](2026-07-27-workspace-registration-deletion.zh.md)）。用户想让一段对话彻底消失时，没有受支持的删除方式。

删除会话比删除文件更难。会话可能有 live Agent，正在运行回合，带着常驻子代理、后台任务和定时提醒；另一个进程可能正打开着它；schedule、投影缓存、Git worktree 和 webhook 运行都保存着它的 id；子代理和侧边对话这些子会话只作为它的组成部分存在。删除不能删掉另一个进程正在写的日志，也不能让侧栏显示删了一半的会话。

## 决策

GUI 在会话菜单中提供“删除”项，在已归档会话设置页提供“删除”操作。删除是永久的，范围包括会话本身、它的子代理和侧边对话；普通 fork 保留自己复制的历史。只有 GUI 提供这个入口：没有模型工具，也没有 CLI、ACP 或 SDK 入口。

**编排。** 由 `WorkspaceRegistry.deleteSession(sessionId, options?)` 负责整个流程，因为注册表已经拥有归档集合、置顶集合、Workspace 记账，以及所有者监听的宿主事件（[Workspace 注册表](../../../../packages/workspace/workspace/README.zh.md)）。删除在自己的 `deletionTail` 串行链上逐个执行；只有最后的注册表更新进入注册表写队列，其他归档、置顶调用从不等待释放。

**步骤。** 注册表检查 root 和后端，并用 `collectDeletionSet` 计算删除集合：root，以及通过 `parentSession` 链接找到的 `subagent` 与 `side` 后代；普通 fork 不在其中。然后：

1. 与归档共用的停止事件 `workspace/session-stop` 以全部成员派发一次：提供方停止成员的工作，live Agent 的持有方 dispose 它们，所有者记下清理所需的内容，等待上限为 `deleteReleaseTimeoutMs`（配置项，默认 3 秒）；超时抛出 `WorkspaceSessionReleaseTimeoutError`，停止本身在后台继续。
2. 注册表为每个成员取得持久化删除预留（跨进程写锁）；成员仍被其他进程占用时抛出 `SessionAlreadyOwnedError`。取得全部写锁后运行可选的 `DeleteSessionOptions.precondition`；返回 false 时不删除任何内容、释放写锁、不派发 `workspace/session-deleted`，并以空 id 列表解析；拒绝时在移除任何内容之前拒绝删除。两种拒绝都不写注册表状态就结束删除，Workspace Controller 将停止超时或被占用成员报告为 `workspace/session-delete-busy`。
3. 预留按后代优先的顺序删除已存储的历史；JSONL 后端先把会话目录重命名为 `~deleting-<十六进制>` 残留名，一步将其移出所有查找，结束预留，再递归移除残留。重命名失败则会话保持完整；残留移除失败只留下残留，由下次项目目录列表清理。
4. 删除成功或移除出错之后，已删除的成员离开 header 索引、所在 Workspace 的记账以及归档和置顶集合，注册表还会让可选的 `sessionProjectionCache` 遗忘它们；仍然存在的成员保留注册表状态。
5. 唯一的删除专用事件 `workspace/session-deleted` 通告已经删除的成员，只派发一次且不被等待；没有删除任何成员的删除不发通告。移除失败映射为 `workspace/session-delete-failed`，并附带仍然存在的 id。

**持久化接缝。** `SessionPersistence` 提供 `capabilities()` 和 `reserveDeletion(id)`（[持久化](../../../../packages/session/session-persistence-jsonl/README.zh.md)）。JSONL 后端报告 `delete: true` 并实现预留；基础 `SessionPersistence` 报告 `delete: false`，并以 `SessionPersistenceDeletionUnsupportedError` 拒绝预留。QiLin 不提供 SQLite 会话持久化后端，因此这套组合中没有第二个拒绝删除的后端。

**所有者。** API Session Controller 保存它创建、恢复或 fork 的 Agent 的 handle，以便 `workspace/session-stop` 通过 dispose 每个 Agent 来释放它们（[Session Controller](../../../../packages/api/session-controller/README.zh.md)）；侧边对话线程通过同一 handle 映射保留，webhook 运行在停止时释放自己创建的 Agent handle。Schedule 的停止移除以成员为目标的 active 宿主任务，并排入它惯常的 `deleted` 变更通知。所有者在 `workspace/session-deleted` 时为已删除成员清理：Schedule 移除仍然以它们为目标的任务，失败的批次从 `pendingForget` 在之后的队列槽重试；投影缓存删除它们的检查点记录；Git worktree 为监听器在 `workspace/session-stop` 时日志仍存在读出的 checkout 登记归档清理，因此被删会话按归档规则回收 checkout，并发出相同的 `worktree/cleanup` 事件（[worktree](../../../../packages/experimental/worktree/README.zh.md)）；Session Controller 为每个已删除成员发出 `api-session/removed`，让客户端移除从未 live 的会话。

`api-session/removed` 表示会话对客户端已不存在。会话离开宿主注册表时，存储仍持有带工作目录的记录就以 `api-session/added` 重新列出，否则以 `api-session/removed` 通告；存储读取失败时不发布任何通知，保留不可用行。删除处理在发出 `api-session/removed` 之前清除每个已删除成员待处理的释放，避免竞态的释放检查把它重新加回。客户端上，被移除会话的行即使是持久子代理也会被删除；`api-session/added` 报告此前 live 的会话现在不可用时会丢弃该会话的投影。

侧边对话有自己的未使用线程清理：Session Controller 的 `sidechatDeleteUnused` Remote 在一个侧边对话 post-fork 自身日志没有使用事件、其 sidechat 描述符为 continuable 且会话未归档时删除它；注册表通过删除前置条件在写锁下复查归档、空闲与使用情况。关闭未使用的侧边对话会在释放后调用它，宿主删除后把线程从列表移除；已使用、正忙、已归档或无法打开的线程保留。

已归档会话设置页的删除操作与会话菜单的删除操作消费同一组 Remote 失败码：`session/not-found`、表示子代理需经创建者删除的 `gateway/bad-request`、`session/delete-unsupported`、`workspace/session-delete-busy` 与 `workspace/session-delete-failed`。设置页把每个码映射为各自的本地化说明；会话菜单把 `session/not-found` 视为已删除，对 busy 码使用重试文案，其余失败使用删除失败文案（[设置页](../../../../packages/client/ui-settings-unarchive-sessions/README.zh.md)）。Workspace baseline 携带控制菜单项的 `sessionDelete` 能力；客户端从确认起通过 `deletingSessionIds` 在本地隐藏这些成员，直到删除结束，删除失败时重新显示；删除成功后已移除的 id 保持隐藏。删除当前会话后会离开它，进入新会话页。

**不阻塞准入。** 删除运行期间注册表不写任何状态，准入闸门仍然只读取归档集合。删除最多持续几秒，因此这段时间里为成员发起的 fork、恢复或消息视为意外行为：它可能使删除失败，从成员 fork 出的侧边对话也会保留来源的历史。

**保留不动的内容。** 复制到别处的内容保留：fork、引用快照、保留期结束前的 spill 输出、附件、遥测和搜索索引条目。浏览器中按会话 id 保存的数据保留，因为不会再被读取。

## 备选方案

**删除专用的释放事件和结果事件。** 在写锁之前单独派发释放事件，或派发一个由载荷携带结果的事件，都能把归档和删除分开，但每个所有者都要理解一个只在超时上与归档不同的删除概念。复用停止事件后，所有者只需理解两个概念：归档与删除共用的停止，以及删除专用的已删除。代价是所有者清理不被等待，并且在已存储历史删除之后执行，因此需要日志的所有者要在停止时记下所需内容。

**用持久标记记录删除。** 开始时写入的标记可以在整个删除期间阻塞准入，让宿主告诉客户端隐藏哪些会话，并让下次启动完成被崩溃打断的删除。取得全部写锁之后，删除很少失败，而标记需要存储版本变更、启动时的收尾路径和一种 wire 帧。失败通常来自那一刻的状态，让用户重试更简单；支持事务删除的后端可以改为让删除本身具备原子性。

**在内存中阻塞准入。** 删除期间在内存中保存成员集合，可以在释放窗口内拒绝 fork 和恢复，但它只覆盖本进程，还会在归档集合之外再增加一个准入来源。这个窗口只有几秒，不值得增加这份状态。

**删除不使用归档的停止事件。** 删除可以只 dispose Agent 而不派发 `workspace/session-stop`，这样删除失败时提醒得以保留。停止同时释放持有方对归档无害，因为所有者会按需恢复 Agent；删除失败会丢失它的提醒，而这些提醒本来就是用户选择删除的。

**释放之前探测写锁。** 只读探测无法区分本进程自己的 Agent 和其他进程。先释放本地持有方，再取得真正的预留，一步就能判定占用。

**无限期等待释放。** dispose 会等待后台工作结算，可能任意长；用户也常常连续删除多个会话。让失败的删除放行删除链，好过卡住。

**会话有活动时拒绝删除。** 归档准入会拒绝有活动的会话。对删除来说，用户选择删除就意味着同意停止工作，拒绝只会多一步操作。

**允许单独删除创建者仍然存在的子代理。** 子代理的日志是父会话工具历史的一部分；单独删除会让父会话指向缺失的子会话。创建者已不存在的子代理可以单独删除，因为没有父会话还能引用它。

**连同源会话删除普通 fork。** fork 带有自己继承的历史副本，是一段独立的对话。

## 后果

用户可以移除一段对话以及只作为它组成部分存在的一切，也可以在另一个窗口中删除；在移除历史之前失败的删除不会改动注册表。代价是删除失败不撤销已发生的效果：

- 已停止的回合和已取消的任务保持停止，所有成员的 active 提醒也不复存在。
- 释放超时后 dispose 在后台继续；结束之前，会话重新出现但无法打开。
- 删除失败或停止工作的归档之后，仍然存在的已释放会话会留在已打开客户端的列表中，直到页面重新加载，因为协议不会重发已释放会话的列表项。
- 删除过程中的崩溃不会被恢复：已移除成员保留其归档和置顶条目，也不会通告删除，因此所有者不会为它们清理，只能依赖自身的检查，例如 schedule 在投递时的检查。
- 删除期间没有任何东西阻塞对成员的 fork、恢复或消息；这类工作可能使删除失败，或让侧边对话保留已删来源的历史。
- 所有者清理在历史移除之后运行且不被等待；注册表只记录其失败，这可能留下孤儿记录。
- 删除集合只计算一次；之后由运行中回合创建的子代理会留在磁盘上，直到创建者消失后再单独删除。
- 上列会话之外复制的内容仍然保留，而 GUI 不会说明这一点，删除确认只点名子代理、侧边对话和定时任务。

## 测试

单元测试覆盖持久化接缝与 JSONL 移除、注册表步骤、拒绝与失败（`packages/workspace/workspace/tests/deletion.spec.ts`、`packages/session/session-persistence-jsonl/tests/deletion.spec.ts`）、所有者监听器（`packages/schedule/schedule/tests/session-delete.spec.ts` 以及 session-controller 与 projection-cache 套件），以及 Workspace feed 与 Remote 错误映射（`packages/api/workspace-controller/tests/workspace-controller.host.spec.ts`、`model.client.spec.ts`）。已归档会话设置页保留自己的删除覆盖；`packages/client/ui-workspace/tests/workspaces-service.client.spec.ts`、`tree.client.spec.ts` 与 `toast.client.spec.tsx` 覆盖删除导航、隐藏行与 toast 键。会话菜单确认弹窗与跨窗口浏览器场景尚无已提交的端到端覆盖。

## 相关

- [Workspace 注册删除](2026-07-27-workspace-registration-deletion.zh.md)——本决策与之保持分离的仅元数据删除。
- [归档运行中工作的会话](2026-09-21-archive-stops-running-session-work.zh.md)——删除复用的停止事件。
- [会话取消归档设置页](2026-09-12-session-unarchive-settings-page.zh.md)——其删除操作共用这套生命周期的设置页。
- [api-session/removed 升级指南](../../../../docs/upgrade-guide/v0.4.1-alpha.1/api-session-removed-event/guide.zh.md) 与 [Workspace 会话删除客户端指南](../../../../docs/upgrade-guide/v0.4.1-alpha.1/workspace-session-delete-client/guide.zh.md)——面向第三方消费方的 wire 与客户端变更。
- [跨进程会话写租约](2026-08-31-cross-process-session-write-lease.zh.md)——删除预留持有的写锁。
