# Agent Note: 本地 Bash 与 PowerShell 共用一个执行器

Status: implemented

[English](2026-12-31-shared-local-shell-executor.md) | 中文

## Problem

本地 Bash 与 PowerShell 提供方各自携带超时、取消、输出收集、spill 与后台读取生命周期，导致二者的 `timedOut` 与取消语义发生漂移，每次修复都要落两遍。两者还导出几乎相同的 `assertServiceable*` 校验辅助函数；在把提供方迁移到同一实现时，QiLin 既有的显式 `resolve(request)` 拆分必须保持不变。

## Decision

`@qilin-agent/shell-local` 提供共享的 `LocalShellExecutor` 基类、`LocalShellConfigFields`，以及带 `LOCAL_SHELL_INVALID_CONFIG` 与 `LOCAL_SHELL_INVALID_REQUEST` 的 `LocalShellError`。`@qilin-agent/bash-local` 与 `@qilin-agent/pwsh-local` 需要 `@qilin-agent/shell-local` 作为对等依赖，保留命令默认值、参数构造、终端环境与后台读取合并，并删除 `assertServiceableBashConfig` 与 `assertServiceablePwshConfig` 导出。共享基类解析工作目录与预算，按终端环境、`env`、`qilinEnv` 的顺序合并环境，使消费游标与偏移读取相互独立，并通过 subprocess 服务在准备与执行之间共用一个截止时间。只有执行器自己的计时器先触发才设置 `timedOut: true`；准备期间调用方取消会以调用方的原因拒绝 `execute()`，`done` 之后、首次读取 `result()` 之前的取消不改变结果，`start()` 不设截止时间。基类依赖 `@qilin-agent/timeout` 与 `@qilin-agent/util-error`。

## Alternatives considered

**保留各提供方的独立实现。** 重复的生命周期已经在漂移，每个行为修复都要两次编辑与两套测试；一个基类加方言钩子消除了这种重复。

**把基类移入 `qilin-shell` Service Definition。** 该 seam 声明执行约定且与提供方无关；具体的本地进程执行器会扩大这个定义，并把每个 shell 消费方耦合到 subprocess 细节。

**保留校验辅助函数导出。** 调用方可以通过已挂载提供方的 `resolve()` 完成校验；额外的头部函数会保留一条位于请求/规格拆分之外的隐式校验路径。

## Consequences

提供方继承对 `@qilin-agent/shell-local` 的对等依赖并共享同一套超时与取消实现；测试覆盖共享执行器的前台、后台、取消与输出上限，沙箱提供方保留各自的参数准备。曾使用已移除校验辅助函数的调用方改用 `ctx.shell.resolve(request)` 并按 `LocalShellError.code` 分支。[Bash/PowerShell 工具对等决定](../feature/2026-08-02-pwsh-tool-bash-parity.zh.md)仍拥有工具层面的对等性。
