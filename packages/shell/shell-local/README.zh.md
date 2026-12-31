---
description: "在本地 shell 提供方之间共享有界的单次命令执行，同时保留各方言的参数与环境设置。"
kind: "package-reference"
---

# @qilin-agent/shell-local

[English](README.md) | 中文

## 概述

Bash 与 PowerShell 提供方使用本库在全新进程中运行每条本地命令。它们共享限制、取消与输出处理，各自选择参数和终端环境。只需要[执行接口](../shell/README.zh.md)的消费方可以省略本库。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

`shell-local` 提供抽象基类 `LocalShellExecutor`，没有可直接挂载的插件入口。请选择 [Bash](../bash-local/README.zh.md) 或 [PowerShell](../pwsh-local/README.zh.md) 作为 `ctx.shell` 提供方。两者都依赖 `ctx.subprocess`，PowerShell 还支持 `pwshPath`。

提供方作者可以用 `LocalShellConfigFields` 构建共享配置 schema。

```text
import z from '@qilin-agent/schemastery'
import { LocalShellConfigFields } from '@qilin-agent/shell-local'

const Config = z.object(LocalShellConfigFields)
```

在挂载的提供方上调用 `resolve(request)` 可以得到执行参数，无需启动进程。预算校验失败时，`LocalShellError.code` 指明需要修正的输入。`LOCAL_SHELL_INVALID_CONFIG` 表示提供方设置无效，`LOCAL_SHELL_INVALID_REQUEST` 表示调用方需要修正 `timeoutMs` 或 `stdoutMaxBytes`。harness 错误序列化会把错误名称和代码记录到工具结果中。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节</summary>

[提供方基类](src/index.ts)解析工作目录和限制。启动时依次应用终端环境、`env`、`qilinEnv`。subprocess 服务负责各流的内存与 spill 上限。`executeArgv` 把消费式游标与偏移读取及最终结果分开维护。

前台的 `execute()`/`run()` 与准备阶段共用一个 deadline：准备阶段到期会返回超时的空输出句柄，准备阶段被调用方取消则以调用方原因 reject。`start()` 不布置 deadline，只跟随调用方信号。两条路径都不会允许晚到的启动。

执行器在结算时记录第一个停止原因。只有它自己的计时器先到才报告 `timedOut: true`；携带相同超时码的上游 deadline 算取消。`done` 之后、首次 `result()` 读取之前的取消不会改变结果。启动失败会在 stderr 留下可读说明，并让 `result()` 以原始错误 reject。

subprocess 服务让运行中的命令在执行器重载后继续存活，并在服务 dispose 时停止它们。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [Shell 执行](../shell/README.zh.md) 说明共享执行句柄与执行器约定。
- [Bash 执行器](../bash-local/README.zh.md) 说明 POSIX 提供方及其设置。
- [PowerShell 执行器](../pwsh-local/README.zh.md) 说明可执行文件选择与编码。
- [Bash 沙箱](../bash-sandbox/README.zh.md) 与 [PowerShell 沙箱](../pwsh-sandbox/README.zh.md) 准备受限参数并报告沙箱事实。
- [Bash 执行器子系统](../../../docs/subsystems/shell.zh.md) 记录共享的请求/spec 词汇。

-----

<a id="model-experience"></a>
## 模型体验

### Shell 命令结果

#### 模型看到什么

`qilin-tool-bash` 与 `qilin-tool-pwsh` 渲染通过本库产生的命令结果；本库自身不注册提示词、工具 schema 或会话事件。

#### Token 影响

本包自身不增加 token；上限来自配置的输出上限与消费方的渲染。

#### KV Cache 影响

不会直接导致 KV Cache 失效；请求前缀的任何变更由具名消费方负责。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

本包每条命令对应一个进程。

- 后续命令无法复用上一条命令的 shell 变量或交互式终端。
- 文件隔离需要沙箱提供方。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文</summary>

配置目录从具体插件类读取字面量注入列表。请同时在具体类和继承基类上保留可见的 subprocess 依赖。

</details>
