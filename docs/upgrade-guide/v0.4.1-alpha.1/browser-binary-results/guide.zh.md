---
kind: upgrade-guide
description: "QiLin 保持二进制 Remote 结果为 base64 字符串；上游的 Blob 传输层另立项延期。"
---

# QiLin 中二进制 Remote 结果保持 base64 字符串

[English](guide.md) | 中文

## 变更

QiLin 不采纳上游的浏览器二进制传输。浏览器中的一元 Remote 结果与文档预览内容继续以 base64 字符串承载二进制数据。QiLin 的网关、连接与 Typert 协议层从未实现后来承载 `Blob` 值的二进制 RPC 传输，因此上游 dsh-v0.4.1-alpha.1 所记录的浏览器行为在此不适用。让 QiLin 迁移到二进制传输层属于另一个独立立项。

文档预览内容保持 `content.kind === 'bytes'` 且 `content.data` 为 base64 字符串。请求参数与现有 multipart 处理保持不变。

第三方影响：从 `workspaceFiles.readBytes` 期望 `Uint8Array` 或 `Blob` 的 DSH 时代浏览器插件，在 QiLin 中会收到 base64 字符串；在传给接受字节的浏览器 API 之前需要先解码。

## 迁移

1. QiLin 插件与内置表层无需迁移；继续用现有辅助函数读取 base64 字符串。不要在运行于 QiLin 的代码中接受上游的 `Blob` 约定。
2. 在自定义文档预览渲染器中，继续把 `content.data` 当作现有 base64 字符串并使用当前的长度字段；不要改用 `content.data.size` 或 `arrayBuffer()`。
3. 读取一个已知文件及其一个范围；确认每个结果都能解码为预期字节，且自定义预览仍能正常渲染。未来若版本加入二进制传输层，会附带各自的指南。
