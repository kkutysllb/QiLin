---
description: "Session V8 到 V9 的恒等格式边界：已发布的 rewind origin。"
kind: "package-reference"
---

# Session 格式 V8 到 V9

[English](README.md) | 中文

## 概述

V8→V9 边界是一次恒等迁移。Session 头部 `origin` 字段的 `rewind` 取值在被登记为格式变更之前就随 V8 发布出去了，因此 V9 的存在就是为了补齐这次版本升级。V9 保留 V8 的全部结构规则：同样的头部字段、同样的事件信封、同样的 JSONL 物理分帧，因此该边界只移动版本字面量。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)

-----

<a id="use-this-package"></a>
## 使用本包

Session 格式目录从本包的 `qilin.sessionFormatMigration` 清单读取并加载它，`8 → 9`。恢复 V8 日志时，每个头部与事件都经 `sessionFormatV8ToV9`：版本字面量移到 9，其余不变——id、坐标、引用、继承切点、`subagent`、`side`、`rewind` origin 取值以及存储的 `agentPreset` 字符串都原样保留。`plugin:` 命名空间的插件记录是可忽略事件，V9 能表示它们，stage 原样转发。随后 `restoreReleasedV9Artifact` 按 V9 校验各行。

rc.5 之前的读取器会因未知 `rewind` origin 拒绝的 V8 日志走同一条迁移路径：恒等迁移接纳完整的已发布 V8 头部联合，因此 3.1.15-rc.5 及之后写入的日志都能恢复为 V9。V9 日志则被所有更旧的读取器按版本检查拒绝。

<a id="understand-the-implementation"></a>
## 理解实现

`releasedV9SessionFormatCodec` 经已发布的 V8 编解码器分帧，只把版本字面量改名。`restoreReleasedV9Artifact` 以 V9 代重新执行已发布的 V8 结构校验，包括以版本 9 记录的活动投递水位、团队模式与重试载荷规则，以及已经包含 `rewind` origin 的 V8 头部准入。该边界不拥有自己的变换：它读 V8 行、改版本、校验结果。除 V8 准入本身之外没有额外拒绝情形；超出已发布 V8 字段集的头部字段会被 V8 校验器以自己的错误拒绝。

## 模型体验

### 历史恢复

#### 模型看到的内容

没有任何不同。恢复的 V8 Session 与 V8 读取器一样呈现相同的消息、工具结果与请求头，包括头部记录 `origin: rewind` 的 Session。

#### Token 影响

该边界只改写头部版本字面量，因此恢复后的 Session 请求的 token 与其 V8 形态相同。

#### KV Cache 影响

在 V9 读取器看到这些行之前，没有任何请求是由它们重建的，因此这次改名不改变已记录的请求，恢复后的提示前缀保持原有字节。

## 已知限制与待办工作

- **只有恒等**——编解码器沿用 V8 分帧，因此 V9 文件与 V8 文件只在头部版本字面量上不同，其余字节不动。
- **不改写已存文件**——持久化层负责读取准备与发布不可变后继；本库不读写任何文件。

<a id="dev-note"></a>
### 开发备注

无。
