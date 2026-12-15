---
description: "基于共享 Office 服务的面向模型 document_render、document_convert 与 document_recalculate 工具。"
kind: "package-reference"
---

# @qilin-agent/tool-document

[English](README.md) | 中文

## 概述

注册 `document_render`、`document_convert` 和 `document_recalculate`，让模型能够检查和转换 Office 文件：一次调用把文档页面、幻灯片或工作表区域渲染成工具结果里的图像，一次把文档转换为另一种格式，一次重算电子表格公式。每次调用都通过挂载的文件系统后端读取源文件，并通过共享的 [`office-to-pdf`](../office-to-pdf/README.zh.md) 服务运行引擎。

## 目录

- [使用此包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延后工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

在模型需要渲染、转换或重算 Office 文档的组合中挂载此插件。它需要 `tools` 注册表和 `fs` 后端，并通过 `officeToPdf` 服务执行引擎工作；未挂载该服务的部署会让每次调用以"不可用"的拒绝失败，而不是缺少工具。`document_render` 接受 `input` 路径，以及可选的 `pages`、`sheet`、`range` 和 `dpi`；`document_convert` 接受 `input` 路径、`format`，以及 CSV 导出用的可选 `sheet`；`document_recalculate` 接受 `input` 路径和 `format`。

`maxImages`、`maxImagePixels`、`maxImageDimension` 和 `maxImageBytes` 限制一次渲染；附件服务自身的限制同时生效，取更小者。

<a id="understand-the-implementation"></a>
## 理解实现

每次调用都通过文件系统后端解析输入、读取其元信息，并在服务运行前读取一个字节，因此读不到源文件的调用不会进入引擎。交给服务的源描述符在有界读取前后都会复核文件版本，并拒绝期间已变更的源文件。服务准入该工作，在预留容量内读取源文件，在私有临时目录中运行引擎，并在操作结束时删除该目录。

转换与重算的结果落在服务的私有输出存储中。工具返回所存文件的绝对路径，并要求模型用 shell 把它复制到目标位置；工具自身不写工作区文件。远程主机上的工作区读不到该宿主路径，因此工具会拒绝该操作，而不是返回无法访问的文件。渲染会把生成的每张 PNG 存入附件服务并返回附件引用，图像以工具结果中的图像块到达模型。

<a id="model-experience"></a>
## 模型体验

### 渲染与转换

#### 模型看到什么

`document_render` 返回一行摘要，说明文件、页数、分辨率和光栅引擎，随后每个渲染页面或工作表区域各有一行标签和一张图像。`document_convert` 与 `document_recalculate` 返回一行，说明源文件、目标格式、大小和临时文件，并附上用 shell 复制该文件的指示。

#### Token 影响

一次渲染的代价是一行摘要、每页一行标签以及图像块；图像受渲染限额和附件服务单消息限额约束。一次转换的代价是一行。

#### KV Cache 影响

无。这些工具返回文件内容或图像，不改变提示词前缀，也不改变已记录的请求。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与延后工作

- **没有技能门控** — 挂载此插件的组合中，三个工具对每个 Agent 都可见，无论是否加载 `office` 技能；技能补充的是工作流指导，而不是能力本身。
- **没有渲染器选择** — 提供方只有一条光栅路径，调用无法指定其他后端。
- **不支持 PDF 转换** — `document_convert` 拒绝 PDF 源文件；只有 `document_render` 接受它。
- **输出文件是临时的** — 转换结果在保留期到期或对话结束时被删除，因此模型必须在本轮结束前完成复制。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
