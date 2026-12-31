# Agent Note: 自动审查按一次模型回复统一判断

Status: implemented

[English](2026-12-31-auto-review-per-response.md) | 中文

## Problem

此前的[逐调用自动审查层](../feature/2026-08-28-auto-review.zh.md)为每个原生调用与每个已启动的 `run_code` 内部调用各发一次审查请求，随后[在拒绝后询问用户](../feature/2026-09-24-auto-review-user-approval-fallback.zh.md)。这成倍增加审查往返，使一次部分允许的回复得以执行部分调用、拒绝其他调用，把审查者的失败变成普通拒绝，并在插件卸载时把活动的 Auto 会话升级为 Full access。该层也没有安全调用跳过、跨调用共享裁决，以及针对整条回复的统一失败询问。

## Decision

`@qilin-agent/experimental-auto-review` 在对话之后、不含工具结果的前提下，对一次模型回复中的所有工具调用统一判断，并把 `run_code` 连同其程序及内部 `tools.*` 调用视为一个调用。默认情况下，仅含安全调用的回复跳过审查（`config.safeCalls`，默认 `true`）。任一拒绝在两种审批策略下都会终止整条回复：被拒绝调用以 `AUTO_REVIEW_DENIED` 失败，被允许的同组调用以 `AUTO_REVIEW_STOPPED` 失败；结果文本以调用在回复中的位置指代它，并把审查者称为 `the auto-permission reviewer`。审查失败时，有人值守的会话就整条回复询问一次，用户拒绝则以 `AUTO_REVIEW_USER_REJECTED` 失败；`AUTO_REVIEW_FAILED` 只在无人可问时保留，而插件未加载时仍选择 Auto 的会话得到 `AUTO_PRESET_UNAVAILABLE`。卸载把活动的 Auto 会话移到 Workspace write，仅在打开中的持久终端阻止收窄沙箱时移到 Full access；除非 `permission` 行配置了 `workspace-write` 与 `danger-full-access`，加载会失败。审查者使用辅助模型 seam（`auxiliary-model-auto-review`），模型 id 包含 `deepseek` 时采用更严格规则，串联压缩摘要，暴露一个 `verdict` 工具，并为每条已审查回复记录一条可忽略的 `plugin:auto-review/review` 条目；选择器把模式标为「自动审查」/Auto，插件页标为「自动权限模式」/Auto permission mode。QiLin 没有 `resolveHost`，因此非本地宿主上的写入审查尚未实现；事件缓存通过带行级豁免的同步 `snapshotEvents()` 回填。

## Alternatives considered

**保留逐调用审查。** 它为每个调用发一次模型请求，并允许一次回复混合执行；回复级单一裁决消除了部分执行与重复权威。

**在每次审查者拒绝后询问用户。** 拒绝是策略决定；事后询问会让 Auto 在每次拒绝时都弹窗，并允许用户在不切换模式的情况下推翻策略。只在技术性失败后询问一次保留了失败路径的可恢复性。

**审查失败时直接按拒绝关闭而不询问。** 这会把一次临时提供方错误变成无法恢复的永久拒绝；先询问一次再使整条回复失败既安全又可用。

**卸载时把 Auto 会话移到 Full access。** 移除安全层不得升级会话；Workspace write 是收窄的下限，只有打开中的持久终端阻止隔离时才使用 Full access。

## Consequences

一次拒绝会压过所有被允许的兄弟调用，因此调用方会同时看到 `AUTO_REVIEW_DENIED` 与 `AUTO_REVIEW_STOPPED`；Auto 要求该层已加载，恢复 Auto 会话时亦然。安全调用清单点名 QiLin 内置工具，必须随工具变化维护；审查成本与延迟按回复而非按调用增长。早先的逐调用与回退笔记保留为被替代设计的记录，当前行为由本笔记拥有。
