---
description: "按文本的公开格式识别其中的凭据，浏览器与 Node 均可用。"
kind: "package-library"
---

# @qilin-agent/util-text-secrets

[English](README.md) | 中文

## 概述

当 Host 或 Client 包需要在文本中查找凭据时，使用 `@qilin-agent/util-text-secrets`。`CredentialScanner` 按公开格式找出模型服务商密钥与令牌、JSON Web Token、私钥块和地址密码，并把每个结果作为一段范围连同命名它的格式一起上报。本包只使用 JavaScript 内置能力，不注册任何东西，扫描状态只保存在调用方创建的 `CredentialScanner` 实例中。

## 目录

- [使用本包](#use-this-package)
- [识别的格式](#recognized-formats)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

它是**库，不是服务也不是插件**：无 `ctx`，也不注册任何东西。消费方为每个匹配器持有一个 `CredentialScanner`，并把上报的每段范围绘制为掩码。

```ts
import { CredentialScanner } from '@qilin-agent/util-text-secrets'

declare const text: string

const scanner = new CredentialScanner()
for (let from = 0; scanner.find(text, from); from = scanner.end) {
  console.log(scanner.kind, scanner.privateKey, text.slice(scanner.start, scanner.end))
}
```

`find(text, from)` 返回从 `from` 起或之后是否有一个凭据，并把最近的一个记录在 `start`、`end`、`kind` 与 `privateKey` 中；没有找到的查询不会改动这些字段。扫描器会记住上一次所给文本的度量结果，因此一个实例对同一文本向前扫描的总代价是线性时间；一个实例同一时刻只服务一个调用方。

-----

<a id="recognized-formats"></a>
## 识别的格式

`CredentialScanner` 只对属于下列格式的值上报范围。`kind` 命名该范围最早候选所属的格式。

| `kind` | 值 | 示例 | 上报范围 |
| --- | --- | --- | --- |
| `prefixed-key` | 模型服务商与 Google API 密钥 | 至少含一个数字的 `sk-…`、`AIza…` | 整个密钥 |
| `prefixed-key` | 代码托管与包仓库令牌 | `ghp_…`、`github_pat_…`、`glpat-…`、`npm_…`、`hf_…` | 整个令牌 |
| `prefixed-key` | 云访问密钥 ID | `AKIA…`、`ASIA…`、`LTAI…`、`AKID…` | 整个 ID |
| `prefixed-key` | 协作与支付令牌 | `xoxb-…`、`sk_live_…`、`rk_test_…`、`whsec_…` | 整个令牌 |
| `prefixed-key` | JSON Web Token | `eyJ….eyJ….…` | 全部三段 |
| `private-key` | 私钥块 | `-----BEGIN … PRIVATE KEY-----` | 到第一条 `END` 行，或文本末尾 |
| `address-password` | 地址密码 | `postgres://user:password@host/db` | 仅密码本身，包括用作密码的令牌 |

重叠的候选取最早的一个，因此不会把一个凭据拆成两段上报。每个 `private-key` 范围以及被私钥块并入的另一个范围的 `privateKey` 均为 true。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部 — 点击展开</summary>

各格式是 [`src/credential-formats.ts`](src/credential-formats.ts) 中的数据：每个格式的起始字面量及其后连续段的校验方式。[`src/format-tables.ts`](src/format-tables.ts) 在首次使用时从该列表推导查找表。扫描器不分配内存。仅字面量的 alternation 找出一个格式可能开始的位置；当一个字面量的后缀可能是另一个字面量的开头时，扫描从该后缀恢复。格式检查是有界字符比较与 sticky 的 `[class]*` 模式，后者在第一个类外字符处停止，没有可回溯的内容。段结束位置、下一个数字与下一个私钥 `END` 行按文本在多次查询间记忆。起点相同时，私钥、地址密码与前缀格式按此顺序获胜。当地址的 `://` 在查询偏移之前时，只有当 `:`、密码与 `@` 依次跟在偏移之后，扫描器才回溯用户名，因此从地址内任意位置发起的查询都会找到同一个密码。[`tests/regex-oracle.ts`](tests/regex-oracle.ts) 把这些格式写成正则表达式，等价测试套件在生成文本上从每个查询偏移比较两者。

</details>

-----

<a id="model-experience"></a>
## 模型体验

无，因为这个包只对调用方拥有的文本上报范围，不注册任何面向模型的内容。

#### KV Cache 影响

无；任何请求内容都由消费方拥有。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **识别要求公开格式** — 不属于[识别的格式](#recognized-formats)之一的凭据不会被上报：形如 `password=…` 或 `API_KEY=…` 的具名赋值、写在句子里的密码、验证码都没有公开格式。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
