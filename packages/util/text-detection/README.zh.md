---
description: "按 Git 的规则判定文件内容是文本还是二进制，并以严格 UTF-8 解码文本，浏览器与 Node 均可用。"
kind: "package-library"
---

# @qilin-agent/util-text-detection

[English](README.md) | 中文

## 概述

当 Host 或 Client 包需要在对比或展示内容之前判断文件内容是文本还是二进制时，使用 `@qilin-agent/util-text-detection`。`isBinary` 采用 Git 的规则：内容的前 8,000 个字节中存在 NUL 字节即为二进制。`decodeText` 对不是二进制且整体为合法 UTF-8 的内容返回其文本，否则返回 `undefined`。本包只使用 `Uint8Array` 与 `TextDecoder`，不保存状态，也不注册任何东西。

## 目录

- [使用本包](#use-this-package)
- [文本与二进制内容](#text-and-binary-content)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

它是**库，不是服务也不是插件**：无 `ctx`，也不注册任何东西。

```ts
import { BINARY_PROBE_BYTES, decodeText, isBinary } from '@qilin-agent/util-text-detection'

declare const head: Uint8Array // the first BINARY_PROBE_BYTES bytes of a file
declare const content: Uint8Array // a complete file

const skip: boolean = isBinary(head)
const text: string | undefined = decodeText(content)
const probe: number = BINARY_PROBE_BYTES
```

`isBinary(bytes)` 最多检查前 `BINARY_PROBE_BYTES` 个字节，因此调用方可以传入完整文件，也可以只传这些前导字节；其后的 NUL 字节不计入。`decodeText(bytes)` 需要完整内容；对二进制或非 UTF-8 内容返回 `undefined`，并去掉前导字节序标记。

-----

<a id="text-and-binary-content"></a>
## 文本与二进制内容

[`@qilin-agent/workspace-changes`](../../deliverables/workspace-changes/README.zh.md) 对每个捕获的文件调用 `isBinary`，Forge 面板对未跟踪与工作区文件调用 `decodeText`。

这就是 Git 在打印 `Binary files differ` 之前应用的测试，因此本包判为二进制的文件，`git diff` 也会以无行的方式显示。按此规则 UTF-16 文本是二进制，因为其 ASCII 字符携带 NUL 字节。

-----

<a id="model-experience"></a>
## 模型体验

无，因为这个包只分类调用方拥有的字节内容，不注册任何面向模型的内容。

#### KV Cache 影响

无；任何请求内容都由消费方拥有。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **仅支持 UTF-8** — `decodeText` 不读取其他编码；UTF-16 与 GBK 等传统代码页返回 `undefined`，调用方将它们视为二进制。
- **两处旧检查保持独立** — `@qilin-agent/util-file-operations` 的 `fileOperation` 在一个执行宿主从其源文本运行的函数内采样 8,192 字节，因此它不引入任何依赖；`@qilin-agent/workspace-files` 则拒绝解码页面中的 NUL 字符。首个 NUL 字节位于 8,000 到 8,191 偏移的内容在本包是文本，对 `FileSystem` 读取则是二进制。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
