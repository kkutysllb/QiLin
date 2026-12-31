---
kind: upgrade-guide
description: "Bash 与 PowerShell 提供方需要共享本地执行器对等依赖，并通过 resolve() 校验设置。"
---

# 更新本地 shell 提供方依赖

[English](guide.md) | 中文

## 变更

`@qilin-agent/bash-local` 与 `@qilin-agent/pwsh-local` 现在需要 `@qilin-agent/shell-local` 作为对等依赖（peer dependency）。共享执行器需要 `@qilin-agent/timeout` 与 `@qilin-agent/util-error`。提供方不再导出 `assertServiceableBashConfig` 或 `assertServiceablePwshConfig`。随附的 profile 无需更改配置。

只有执行器自己的计时器先触发时才报告 `timedOut: true`。如果调用方先取消，即使使用超时错误码，准备期间 `execute()` 会以调用方的原因拒绝，运行中的命令报告 `aborted: true`。在 `done` 之后、首次读取 `result()` 之前的取消不再改变结果。

预算无效时 `resolve()` 抛出 `LocalShellError`。提供方设置无效时，工具结果记录错误名与 `LOCAL_SHELL_INVALID_CONFIG`，模型收到相同文本。

## 迁移

1. 如果手工管理对等依赖，在 `package.json` 中加入与提供方同版本的 `@qilin-agent/shell-local`。保留 `@qilin-agent/timeout` 与 `@qilin-agent/util-error` 的安装。按原方式挂载具体提供方。
2. 删除对两个校验辅助函数的调用。对已挂载的提供方调用 `ctx.shell.resolve(request)`，在不启动进程的情况下校验当前设置并取得命令规格。
3. 确认提供方正常加载，且 `ctx.shell.resolve({ command: 'echo ok' })` 返回配置的超时与输出上限。遇到 `LOCAL_SHELL_INVALID_CONFIG` 时修正提供方设置；遇到 `LOCAL_SHELL_INVALID_REQUEST` 时修正单次调用覆盖值。
4. 把准备期间调用方的取消作为 `execute()` 的拒绝处理。拿到句柄后，从 `result()` 读取停止标志。
