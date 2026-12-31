# Agent Note: 二进制 RPC 传输与 Blob 结果保持延期

Status: implemented

[English](2026-12-31-binary-rpc-transport-deferred.md) | 中文

## Problem

上游 dsh-v0.4.1-alpha.1 在浏览器中以 `Blob` 暴露二进制 Remote 结果与文档预览内容，其基础是其网关、连接 multipart 解析与 Typert `Uint8Array` 协议自 dsh-v0.1.7-alpha.1 起就携带的二进制 RPC 传输。QiLin 重写过的 api/remotes、连接与 Typert 层从未采纳该传输，二进制字段仍以 base64 字符串承载。只移植上游改动会缺少可依赖的传输层，而移植整套传输层只增加协议能力、没有产品功能变化。

## Decision

QiLin 延期二进制 RPC 传输与浏览器 `Blob` 结果约定。二进制字段在一元 Remote 结果与文档预览内容中保持 base64 字符串（`content.kind === 'bytes'` 且 `content.data` 为 base64 字符串），消费方继续用既有辅助函数解码。上游的 Blob 优化及其依赖的 typert 生成器/协议改动不移植。延期记录在对齐计划与风险登记中；未来的二进制传输项目将一并拥有网关结果编码、连接 multipart 解析、typert 协议类型、workspace-files 二进制读取以及浏览器侧 `Blob` 转换。

## Alternatives considered

**在本次对齐中移植整套二进制 RPC 层。** 这会触及网关、连接、Typert、workspace-files 以及每个二进制消费方，却没有当前产品功能或用户可见收益，而且 0.4.1-alpha.1 的改动只是该层之上的性能优化。

**在 base64 字符串之上加一个 Blob 解码适配器。** 它会在协议不变的情况下呈现 `Blob` 形态的 API，掩盖缺失的传输层，并让浏览器插件误以为自己得到了上游约定。

**不说明 DSH 时代的期望差异。** 期望从 `workspaceFiles.readBytes` 得到 `Uint8Array` 或 `Blob` 的 DSH 时代浏览器插件会无解释地失败；第三方兼容说明现在写明 QiLin 返回 base64 字符串。

## Consequences

从 DSH 移植过来的浏览器插件必须先解码 base64，才能使用浏览器字节 API；文档预览渲染器保持把 `content.data` 作为已可处理的字符串。在另一个项目加入传输层并附带各自的升级指南之前，QiLin 的二进制协议约定保持 base64。对齐计划记录了延期与确切受影响范围，使后续工作从已知缺口开始，而不必重新发现。
