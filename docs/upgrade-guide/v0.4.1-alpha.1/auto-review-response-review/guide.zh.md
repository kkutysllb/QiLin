---
kind: upgrade-guide
description: "自动模式按回复整批审查，拒绝即整批终止，仅在审查失败后询问用户，移除插件时把会话降到 Workspace write。"
---

# 自动模式按每次回复审查

[English](guide.md) | 中文

## 变更

此前，实验性的 `@qilin-agent/experimental-auto-review` 层会分别审查每个原生调用与每个 `run_code` 内部调用；当审批策略为 `ask` 时，它会在拒绝后询问用户；审查本身失败时以 `AUTO_REVIEW_FAILED` 使调用失败；应用运行期间移除插件时，会把活动的 Auto 会话移到 Full access。

现在，自动授权把一次模型回复中的所有工具调用放在一起判断，并把 `run_code` 连同其程序与内部 `tools.*` 调用作为一个调用审查。默认情况下，仅包含安全调用的回复跳过审查。只要审查者拒绝任一调用，该回复的所有调用都不执行，无论审批策略是哪一种：被拒绝的调用以 `AUTO_REVIEW_DENIED` 失败，被允许的同组调用以新错误码 `AUTO_REVIEW_STOPPED` 失败。结果文本以调用在回复中的位置而不是工具名称来指代它，并把审查者称为 `the auto-permission reviewer`。审查失败时，有人值守的会话会就整条回复询问用户一次；用户拒绝则以新错误码 `AUTO_REVIEW_USER_REJECTED` 使这些调用失败。`AUTO_REVIEW_FAILED` 现在只在无人可问时出现。插件未加载（例如应用关闭期间）时，仍选择 Auto 的会话发出的调用会以 `AUTO_PRESET_UNAVAILABLE` 被拒绝。应用运行期间移除插件会把活动的 Auto 会话移到 Workspace write，若打开中的持久终端阻止收窄沙箱则移到 Full access；并且除非 `permission` 行配置了 `workspace-write` 与 `danger-full-access`，插件加载会失败。模型 id 包含 `deepseek` 的审查模型按[更严格的规则](../../../../packages/experimental/auto-review/README.zh.md#use-this-package)判断。在 QiLin 中，选择器把该模式显示为「自动审查」（英文界面为 Auto）并带 `EXP` 标记，插件页分区名为「自动权限模式」（英文界面为 Auto permission mode），标识符保持原名（`auto`、`auto-review`）。

QiLin 的限制：QiLin 没有 `resolveHost`，因此非本地宿主上的写入审查尚未实现；会话尚未提供异步范围读取器，事件缓存通过带豁免的同步 `snapshotEvents()` 回填；被审查的调用目前也没有 Web 徽标。

Web 与无头 profile 中的 Auto 使用者，以及读取 Auto 错误码或结果文本的脚本会受影响。

## 迁移

1. 确认 profile 的 `permission` 行仍配置了 `workspace-write` 与 `danger-full-access` 预设；默认的 Web 与无头 profile 已经这样配置。
2. 更新读取 `qilin --profile headless --json` 输出中 `tool_result.error.code` 的脚本，使其接受 `AUTO_REVIEW_STOPPED`、`AUTO_REVIEW_USER_REJECTED` 与 `AUTO_PRESET_UNAVAILABLE`，并停止匹配旧的 `Auto review rejected tool "<name>"` 文本以及其他以 `Auto review` 开头的结果文本。
3. 审查默认使用当前对话的模型。要更改它，打开**设置 → 模型**，在辅助模型选择器中选择审查者，或在 `auxiliary-model-auto-review` 上设置 `config.model`。id 不含 `deepseek` 的模型使用标准规则。
4. 要审查每条回复（包括读取与工作区写入），在 `auto-review` 行上设置 `safeCalls: false`。
5. 在会话中选择「自动审查」，让它运行一条命令，并确认插件页列出了自动权限模式设置，且工具行显示盾牌标记。
